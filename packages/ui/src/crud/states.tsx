export function EntityLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="py-8 text-center text-sm text-muted-foreground">
      {label}
    </div>
  )
}

export function EntityError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : 'Something went wrong'
  return (
    <div
      role="alert"
      className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive"
    >
      {message}
    </div>
  )
}

export function EntityEmpty({ label = 'No records yet' }: { label?: string }) {
  return <div className="py-8 text-center text-sm text-muted-foreground">{label}</div>
}
