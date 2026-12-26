/**
 * dataStore.js — Firestore persistence layer
 *
 * Firestore structure:
 *   users/{doctorId}/{collection}/{docId}
 *   users/{doctorId}/patients/{patientId}/visits/{visitId}  ← nested subcollection
 *
 * API:
 *   dataStore.getAll(collPath)           — e.g. 'patients' or 'patients/abc/visits'
 *   dataStore.getAllGroup(collName)       — collectionGroup query (e.g. 'visits' across all patients)
 *   dataStore.getById(collPath, id)
 *   dataStore.getByIdGroup(collName, id) — find doc in any subcollection by id
 *   dataStore.create(collPath, record)
 *   dataStore.update(collPath, id, patch)
 *   dataStore.remove(collPath, id)
 *   dataStore.query(collPath, filterFn)
 *   dataStore.getMeta(key)
 *   dataStore.setMeta(key, value)
 */

import { db, auth } from './firebase'
import {
  collection as fsCollection,
  doc as fsDoc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collectionGroup,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  runTransaction,
} from 'firebase/firestore'

// Active branch override — set when a doctor switches to another branch in their org
let _activeBranchUid = null

export function setActiveBranchUid(uid) {
  _activeBranchUid = uid ?? null
}

export function getActiveBranchUid() {
  return _activeBranchUid
}

export function getCurrentDoctorId() {
  if (_activeBranchUid) return _activeBranchUid
  let session = null
  try { session = JSON.parse(localStorage.getItem('clinic_crm_doctor') ?? 'null') } catch {}
  if (session?._role === 'receptionist' && session?.id) return session.id
  // Firebase Auth restores currentUser asynchronously after a page load. Fall
  // back to the cached session so listeners can start (and serve from the
  // IndexedDB cache) without waiting for that — Firestore itself still holds
  // network requests until auth has initialised, so rules see the real user.
  return auth?.currentUser?.uid ?? session?.id ?? null
}

// Cache-first one-time read: calls back with the IndexedDB-cached result right
// away (if any), then once more with the server-confirmed result, then stops
// listening. Unlike getDocs(), which blocks on a server round trip, this paints
// cached data immediately; unlike a live subscription, it doesn't keep
// re-reading the collection for as long as the page stays open. Re-listening
// also lets Firestore send only docs changed since the last sync.
function listenOnce(q, callback, onError) {
  let unsub = null
  let done  = false
  unsub = onSnapshot(q, { includeMetadataChanges: true }, snap => {
    if (done) return
    // Skip an empty cache-only snapshot — it just means nothing is cached yet.
    if (snap.metadata.fromCache && snap.empty) return
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })), { fromCache: snap.metadata.fromCache })
    if (!snap.metadata.fromCache) {
      done = true
      // onSnapshot can fire synchronously before unsub is assigned
      if (unsub) unsub(); else queueMicrotask(() => unsub?.())
    }
  }, err => {
    done = true
    onError?.(err)
  })
  return () => { done = true; unsub?.() }
}

function getCollectionRef(doctorId, collPath) {
  const parts = collPath.split('/')
  let ref = fsDoc(db, 'users', doctorId)
  for (let i = 0; i < parts.length; i++) {
    ref = i % 2 === 0 ? fsCollection(ref, parts[i]) : fsDoc(ref, parts[i])
  }
  return ref
}

function listenList(ref, callback, { onError, trackCache = false } = {}) {
  let items
  return onSnapshot(ref, { includeMetadataChanges: trackCache }, snap => {
    // A metadata-only server confirmation shouldn't rebuild the whole list.
    if (!items || !trackCache || snap.docChanges().length) {
      items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    }
    callback(items, { fromCache: snap.metadata.fromCache })
  }, onError)
}

export const dataStore = {
  async getAll(collPath) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return []
    const snap = await getDocs(getCollectionRef(doctorId, collPath))
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
  },

  async getAllGroup(collName) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return []
    const q = query(collectionGroup(db, collName), where('doctorId', '==', doctorId))
    const snap = await getDocs(q)
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
  },

  async getById(collPath, id) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return null
    const ref  = fsDoc(getCollectionRef(doctorId, collPath), id)
    const snap = await getDoc(ref)
    return snap.exists() ? { id: snap.id, ...snap.data() } : null
  },

  subscribeById(collPath, id, callback, onError) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return () => {}
    const ref = fsDoc(getCollectionRef(doctorId, collPath), id)
    return onSnapshot(ref, { includeMetadataChanges: true }, snap => {
      // A cold cache cannot tell us that a patient was deleted.
      if (!snap.exists() && snap.metadata.fromCache) return
      callback(snap.exists() ? { id: snap.id, ...snap.data() } : null, snap.metadata.fromCache)
    }, onError)
  },

  async getByIdGroup(collName, id) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return null
    const q = query(
      collectionGroup(db, collName),
      where('doctorId', '==', doctorId),
      where('id', '==', id),
      limit(1)
    )
    const snap = await getDocs(q)
    if (snap.empty) return null
    const d = snap.docs[0]
    return { id: d.id, ...d.data() }
  },

  async create(collPath, record) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) throw new Error('Not authenticated')
    const now   = new Date().toISOString()
    const saved = { ...record, doctorId, createdAt: record.createdAt ?? now, updatedAt: now }
    const ref   = fsDoc(getCollectionRef(doctorId, collPath), record.id)
    await setDoc(ref, saved)
    return saved
  },

  async update(collPath, id, patch) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return null
    const ref  = fsDoc(getCollectionRef(doctorId, collPath), id)
    const snap = await getDoc(ref)
    if (!snap.exists()) return null
    // Only write the changed fields. Re-sending the read snapshot would
    // overwrite unrelated edits made while this request was in flight.
    const changes = { ...patch, updatedAt: new Date().toISOString() }
    await updateDoc(ref, changes)
    return { id, ...snap.data(), ...changes }
  },

  // Atomically add `delta` to a numeric field, never going below `min`.
  // A transaction (not read-then-write) so concurrent adjustments to the same
  // doc — e.g. two bills, or two lines of one bill — can't overwrite each other.
  async adjustNumber(collPath, id, field, delta, min = 0) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return null
    const ref = fsDoc(getCollectionRef(doctorId, collPath), id)
    return runTransaction(db, async tx => {
      const snap = await tx.get(ref)
      if (!snap.exists()) return null
      const next = Math.max(min, (Number(snap.data()[field]) || 0) + delta)
      const patch = { [field]: next, updatedAt: new Date().toISOString() }
      tx.update(ref, patch)
      return { id, ...snap.data(), ...patch }
    })
  },

  async remove(collPath, id) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return false
    const ref = fsDoc(getCollectionRef(doctorId, collPath), id)
    await deleteDoc(ref)
    return true
  },

  async query(collPath, filterFn) {
    const all = await this.getAll(collPath)
    return all.filter(filterFn)
  },

  // Server-side equality filter — use instead of query()/subscribe() + a JS
  // predicate whenever the filter is a single field equality check (e.g.
  // patientId === x). query() fetches the *entire* collection and filters in
  // JS, which bills for every document every time; these only read matches.
  async getWhere(collPath, field, op, value) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return []
    const q    = query(getCollectionRef(doctorId, collPath), where(field, op, value))
    const snap = await getDocs(q)
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
  },

  subscribeWhere(collPath, field, op, value, callback, options) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return () => {}
    const q = query(getCollectionRef(doctorId, collPath), where(field, op, value))
    return listenList(q, callback, options)
  },

  async getMeta(key_) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return null
    const ref  = fsDoc(db, 'users', doctorId, 'meta', key_)
    const snap = await getDoc(ref)
    return snap.exists() ? snap.data().value : null
  },

  async setMeta(key_, value) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return
    const ref = fsDoc(db, 'users', doctorId, 'meta', key_)
    await setDoc(ref, { value })
  },

  // options.limit — cap to the N most recent docs (by createdAt) instead of
  // streaming the entire collection on every write. Use for collections that
  // grow unbounded over a clinic's lifetime (e.g. notifications) so a single
  // write doesn't re-sort/re-render the full history on every snapshot.
  subscribe(collPath, callback, options = {}) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return () => {}
    const ref = options.limit
      ? query(getCollectionRef(doctorId, collPath), orderBy('createdAt', 'desc'), limit(options.limit))
      : getCollectionRef(doctorId, collPath)
    return listenList(ref, callback, options)
  },

  // See listenOnce above. callback(docs, { fromCache }) fires 1–2 times.
  loadOnce(collPath, callback, onError) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) { callback([], { fromCache: false }); return () => {} }
    return listenOnce(getCollectionRef(doctorId, collPath), callback, onError)
  },

  loadOnceGroup(collName, callback, onError) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) { callback([], { fromCache: false }); return () => {} }
    const q = query(collectionGroup(db, collName), where('doctorId', '==', doctorId))
    return listenOnce(q, callback, onError)
  },

  subscribeGroup(collName, callback, options = {}) {
    const doctorId = getCurrentDoctorId()
    if (!doctorId) return () => {}
    const group = query(collectionGroup(db, collName), where('doctorId', '==', doctorId))
    const q = options.limit ? query(group, orderBy(options.orderBy, 'desc'), limit(options.limit)) : group
    return listenList(q, callback, options)
  },
}
