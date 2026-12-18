import { useMemo } from 'react'
import { barY, defineChart } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { tooltip } from '@tanstack/charts/tooltip'
import { useWidget } from '@mwillbanks/elysia-mcp-adapter-ui/widgets'

interface WidgetData {
  byStatus: Array<{ status: string; count: number; total: number }>
}

function StatusBars({ status, count, total }: { status: string; count: number; total: number }) {
  const definition = useMemo(() => {
    const rows = [
      { metric: 'count', value: count },
      { metric: 'total', value: total }
    ]
    return defineChart({
      marks: [barY(rows, { x: 'metric', y: 'value' })],
      scales: {
        x: { scale: () => scaleBand().padding(0.18) },
        y: { scale: scaleLinear, nice: true }
      },
      tooltip
    })
  }, [count, total])

  return (
    <section>
      <p>
        {status}: count {count}, total {total}
      </p>
      <Chart definition={definition} height={160} ariaLabel={`${status} count and total`} />
    </section>
  )
}

export function MetricsCard() {
  const { data } = useWidget<WidgetData>()
  return (
    <section data-marker="metrics-card">
      {(data?.byStatus ?? []).map((row) => (
        <StatusBars key={row.status} {...row} />
      ))}
    </section>
  )
}
