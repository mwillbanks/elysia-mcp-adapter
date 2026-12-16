import { useContext } from 'react'
import { WidgetContext, type WidgetContextValue } from './context.js'

/** Widget runtime context; throws outside `<WidgetShell>`. */
export function useWidget<TData = unknown>(): WidgetContextValue<TData> {
  const value = useContext(WidgetContext)
  if (!value) throw new Error('useWidget must be used within <WidgetShell>')
  return value as WidgetContextValue<TData>
}
