import { useWidget } from '@mwillbanks/elysia-mcp-adapter-ui/widgets'
import { formatMoney, orderCardMarker } from './money.js'

interface OrderData {
  id: string
  status: string
  total: number
}

/** Widget surface component. Lives in its own module and imports a helper:
 * only the `defModule` build path bundles this correctly (see build.ts). */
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
