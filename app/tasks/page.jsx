'use client'
import { AppLayout } from '@/components/layout/AppLayout'
import { TasksPanel } from '@/components/tasks/TasksPanel'
import { useTasks } from '@/hooks/useTasks'

export default function TasksPage() {
  const tasks = useTasks()
  return (
    <AppLayout title="Tasks">
      <div className="max-w-4xl mx-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden">
        {tasks.loading ? (
          <div className="px-6 py-10 text-center text-sm text-gray-400">Loading tasks…</div>
        ) : (
          <TasksPanel tasks={tasks} full />
        )}
      </div>
    </AppLayout>
  )
}
