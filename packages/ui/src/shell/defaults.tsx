import type { ShellProps, SidebarProps } from '../crud/registry-parts.js'

export function DefaultSidebar({
  items = [],
  currentPath,
  onNavigate,
  footer,
  title
}: SidebarProps) {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-card p-4">
      {title ? <p className="mb-4 font-semibold">{title}</p> : null}
      <nav aria-label="Entities">
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.path}>
              <a
                href={item.path}
                aria-current={item.path === currentPath ? 'page' : undefined}
                className="block rounded-md px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                onClick={(e) => {
                  e.preventDefault()
                  onNavigate?.(item.path)
                }}
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {footer ? <div className="mt-auto pt-4">{footer}</div> : null}
    </aside>
  )
}

export function DefaultShell({ title, sidebar, header, pageActions, children }: ShellProps) {
  return (
    <div className="flex min-h-full">
      {sidebar}
      <div className="flex min-w-0 flex-1 flex-col">
        {header ? (
          <header className="flex items-center justify-between border-b border-border px-6 py-3">
            <span className="font-semibold">{title}</span>
            <span>{header}</span>
          </header>
        ) : null}
        {pageActions ? (
          <div className="flex items-center justify-end gap-2 px-6 py-2">{pageActions}</div>
        ) : null}
        <main className="min-w-0 flex-1 p-6">{children}</main>
      </div>
    </div>
  )
}
