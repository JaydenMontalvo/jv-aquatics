import { Card, Row, Rows } from '../components/Card'
import { NAV_ICONS } from '../components/icons'
import { PageHeader } from '../components/PageHeader'
import { useShop } from '../hooks/useShop'
import { MORE_ITEMS } from '../lib/nav'

/** Everything that is not one of the four everyday tabs, as a plain list. */
export function More() {
  const { counts } = useShop()
  return (
    <>
      <PageHeader title="More" />
      <Card>
        <Rows>
          {MORE_ITEMS.map((item) => (
            <Row
              key={item.to}
              icon={NAV_ICONS[item.to]}
              title={item.label}
              sub={item.detail}
              to={item.to}
              query={item.query}
              end={
                item.to === '/assistant' && counts.suggestions > 0 ? (
                  <span className="badge">
                    {counts.suggestions}
                    <span className="visually-hidden"> suggestions waiting</span>
                  </span>
                ) : undefined
              }
            />
          ))}
        </Rows>
      </Card>
    </>
  )
}
