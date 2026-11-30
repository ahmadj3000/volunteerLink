import { useEffect, useState } from 'react'
import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, Loading, Notice } from '@/components/bits'
import { OpportunityRow } from '@/components/opportunity-row'
import { PageHeader } from '@/components/page-header'
import { ngoApi } from '../../lib/ngo-api'
import ApplyButton from '../ahmad/ApplyButton'

export default function Opportunities({ isVolunteer = false }) {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [testBusy, setTestBusy] = useState(false)
  const [testResult, setTestResult] = useState(null)
  const [testError, setTestError] = useState('')

  useEffect(() => {
    let active = true

    ngoApi('/opportunities')
      .then((data) => {
        if (!active) return
        setItems(data.items)
        setCursor(data.nextCursor)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function load(more = false) {
    setLoading(true)
    setError('')

    try {
      const path = more && cursor
        ? `/opportunities?cursor=${encodeURIComponent(cursor)}`
        : '/opportunities'

      const data = await ngoApi(path)

      setItems((previous) => {
        const combined = more ? [...previous, ...data.items] : data.items

        return [...new Map(
          combined.map((item) => [item.opportunityId, item]),
        ).values()]
      })

      setCursor(data.nextCursor)
    } catch (error) {
      setError(error.message)
    } finally {
      setLoading(false)
    }
  }

  async function testBackend(endpoint) {
    setTestBusy(true)
    setTestResult(null)
    setTestError('')

    try {
      setTestResult(await ngoApi(endpoint))
    } catch (error) {
      setTestError(error.message)
    } finally {
      setTestBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Explore opportunities"
        subtitle="Discover opportunities that connect your time and skills with communities that need them."
        action={
          <Button
            variant="secondary"
            onClick={() => load()}
            disabled={loading}
          >
            <RefreshCwIcon aria-hidden className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      {error && <Notice tone="error">{error}</Notice>}

      <Card>
        <CardContent className="-mx-2 grid gap-1">
          {loading && items.length === 0 && <Loading>Loading opportunities…</Loading>}

          {!loading && !error && items.length === 0 && (
            <Empty title="No open opportunities on this page">
              {cursor
                ? 'Choose Load more to check the next page.'
                : 'Check back when an NGO posts an opportunity.'}
            </Empty>
          )}

          {items.map((item) => (
            <OpportunityRow
              key={item.opportunityId}
              opportunity={item}
              actions={isVolunteer ? <ApplyButton opportunity={item} /> : undefined}
            />
          ))}

          {cursor && (
            <div className="px-2 pt-2">
              <Button variant="outline" onClick={() => load(true)} disabled={loading}>
                {loading ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {import.meta.env.DEV && (
        <Card>
          <CardHeader>
            <CardTitle>Local backend connection test</CardTitle>
            <CardDescription>Only shown in local development.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => testBackend('/me')} disabled={testBusy}>
                Test authenticated backend
              </Button>
              <Button variant="outline" onClick={() => testBackend('/ngo/access')} disabled={testBusy}>
                Test NGO access
              </Button>
              <Button variant="outline" onClick={() => testBackend('/admin/access')} disabled={testBusy}>
                Test admin access
              </Button>
            </div>

            {testError && <Notice tone="error">{testError}</Notice>}

            {testResult && (
              <pre className="overflow-auto rounded-[10px] bg-muted p-[15px] text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
                {JSON.stringify(testResult, null, 2)}
              </pre>
            )}
          </CardContent>
        </Card>
      )}
    </>
  )
}
