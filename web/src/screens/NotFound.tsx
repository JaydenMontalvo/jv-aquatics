import { Link } from '../components/Link'
import { PageHeader } from '../components/PageHeader'
import { EmptyState } from '../components/States'

export function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState
        title="There is nothing at this address"
        action={
          <Link to="/" className="button">
            Go to Home
          </Link>
        }
      >
        The link may be old, or the plant or conversation it pointed to may have been removed.
      </EmptyState>
    </>
  )
}
