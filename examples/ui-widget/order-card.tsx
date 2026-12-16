import { useWidget } from '@mwillbanks/elysia-mcp-adapter-ui/widgets'
import { formatMoney, orderCardMarker } from './money.js'

// fallow-ignore-start code-duplication -- standalone examples mirror ui-admin intentionally
interface OrderData {
  id: string
  status: string
  total: number
}

/** Widget-only surface: no shell, no router — `useWidget` data comes from the
 * `orders.track` tool result. Imports a local helper, so build via defModule. */
export function OrderCard() {
  const { data } = useWidget<OrderData>()
  return (
    <section data-marker={orderCardMarker}>
      <h2>Order {data?.id ?? '…'}</h2>
      <p>
        Status: {data?.status ?? 'unknown'} · Total: {data ? formatMoney(data.total) : 'unknown'}
      </p>
    </section>
  )
}
// fallow-ignore-end code-duplication
