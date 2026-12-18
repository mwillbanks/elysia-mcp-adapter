import { useEffect, useMemo, useState } from 'react'
import { barY, defineChart } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { tooltip } from '@tanstack/charts/tooltip'
import type { McpUiClient } from '@mwillbanks/elysia-mcp-adapter-ui'
import type { CrudNavigateAction } from '@mwillbanks/elysia-mcp-adapter-ui/crud'
import type { ManifestEntity } from '@mwillbanks/elysia-mcp-adapter-ui/manifest'

interface StatusRow {
  status: string
  count: number
  total: number
}
interface OrderRow {
  id: string
  reference: string
  status: string
  total: number
  city: string
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** Shop dashboard: revenue by status, and the latest orders. */
export function MetricsPage({
  client,
  navigate
}: {
  client: McpUiClient
  navigate?: (action: CrudNavigateAction) => void
}) {
  const [rows, setRows] = useState<StatusRow[]>([])
  const [recent, setRecent] = useState<OrderRow[]>([])
  useEffect(() => {
    void client.call('orders.metrics').then((result) => {
      const data = result as { byStatus?: StatusRow[] }
      setRows(data?.byStatus ?? [])
    })
    void client.call('orders.list', { query: { page: 1, pageSize: 5 } }).then((result) => {
      const data = result as { items?: OrderRow[] }
      setRecent(data?.items ?? [])
    })
  }, [client])
  const orders = rows.reduce((sum, row) => sum + row.count, 0)
  const revenue = rows.reduce((sum, row) => sum + row.total, 0)
  const pending = rows.find((row) => row.status === 'pending')?.count ?? 0
  const definition = useMemo(
    () =>
      defineChart({
        marks: [barY(rows, { x: 'status', y: 'total' })],
        scales: {
          x: { scale: () => scaleBand().padding(0.2) },
          y: { scale: scaleLinear, nice: true }
        },
        tooltip
      }),
    [rows]
  )
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-semibold">Dashboard</h2>
        <p className="text-sm text-muted-foreground">Revenue and the latest orders in this shop.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Orders" value={String(orders)} />
        <Stat label="Revenue" value={money.format(revenue)} />
        <Stat label="Pending" value={String(pending)} />
      </div>
      <div className="rounded-lg border border-border bg-card p-4">
        <h3 className="mb-2 text-sm font-medium">Revenue by status</h3>
        <Chart definition={definition} height={240} ariaLabel="Revenue by status" />
      </div>
      <div className="rounded-lg border border-border">
        <h3 className="border-b border-border px-4 py-3 text-sm font-medium">Latest orders</h3>
        <table className="w-full text-sm">
          <tbody>
            {recent.map((order) => (
              <tr key={order.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2">
                  <button
                    type="button"
                    className="font-medium underline"
                    onClick={() =>
                      navigate?.({
                        view: 'detail',
                        entity: { key: 'orders' } as ManifestEntity,
                        id: order.id
                      })
                    }
                  >
                    {order.reference}
                  </button>
                </td>
                <td className="px-4 py-2 capitalize">{order.status}</td>
                <td className="px-4 py-2">{order.city}</td>
                <td className="px-4 py-2 text-right">{money.format(order.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  )
}
