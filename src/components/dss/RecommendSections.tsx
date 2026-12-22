import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { useGapGrid } from '../../data/dssGap'
import { RECOMMEND_YEAR, useRecommendations, type RecommendationsResponse } from '../../data/dssRecommend'
import { formatCount } from '../../data/opsCounts'
import { useSessionEndedOn401 } from '../../data/useSessionEndedOn401'
import { formatYear } from '../../i18n/formatYear'
import { useLanguage } from '../../i18n/LanguageContext'
import { DssInfo } from './DssParts'
import { GapGridMap } from './GapGridMap'
import { RecommendCityMap } from './RecommendCityMap'
import { RecommendLegend, RecommendNotes, RecommendTable } from './RecommendTable'
import { SiteLayers } from './SiteLayers'

function RecommendInfo({ data }: { data: RecommendationsResponse | null }) {
  const { t, language } = useLanguage()
  const size = data ? formatCount(Math.round(data.assumed_area_sqm)) : '…'
  return (
    <DssInfo
      name={t.dss.recInfoName}
      answers={t.dss.recInfoAnswers.replace('{size}', size).replace('{year}', formatYear(RECOMMEND_YEAR, language))}
      decides={t.dss.recInfoDecides}
    />
  )
}

function LoadError({ retry }: { retry: () => void }) {
  const { t } = useLanguage()
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-[13px] text-red-700">
      <p className="font-semibold">{t.dss.recLoadError}</p>
      <Button className="mt-3" variant="secondary" onClick={retry}>
        {t.common.retry}
      </Button>
    </div>
  )
}

function Loading() {
  const { t } = useLanguage()
  return (
    <p role="status" className="text-[13px] text-slate">
      {t.dss.recLoading}
    </p>
  )
}

/** /dss "Top 20 sites": the citywide greedy list on a Bangkok map. */
export function CityRecommendations() {
  const { t, language } = useLanguage()
  const state = useRecommendations()
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  const data = state.status === 'ready' ? state.data : null
  return (
    <Card
      className="mt-6"
      title={t.dss.recTitleCity}
      subtitle={t.dss.recSubtitleCity.replace('{year}', formatYear(RECOMMEND_YEAR, language))}
      info={<RecommendInfo data={data} />}
    >
      {data ? (
        <div className="space-y-4" data-rec-view="citywide">
          <RecommendNotes data={data} />
          <RecommendCityMap data={data} />
          <RecommendLegend />
          <RecommendTable data={data} />
        </div>
      ) : state.status === 'error' ? (
        <LoadError retry={state.retry} />
      ) : (
        <Loading />
      )}
    </Card>
  )
}

/** /dss/subdistrict/:code: the sub-district's top 5 sites over its 2025 Gap Grid. */
export function SubdistrictRecommendations({ code, name }: { code: string; name: string }) {
  const { t, language } = useLanguage()
  const state = useRecommendations(code)
  const gap = useGapGrid(RECOMMEND_YEAR, code)
  useSessionEndedOn401(state.status === 'error' ? state.error : gap.status === 'error' ? gap.error : null)
  const data = state.status === 'ready' ? state.data : null
  const yearText = formatYear(RECOMMEND_YEAR, language)

  let body
  if (state.status === 'error') body = <LoadError retry={state.retry} />
  else if (!data) body = <Loading />
  else if (data.critical_cells === 0 || data.sites.length === 0)
    body = (
      <p className="rounded-lg border border-dashed border-line-2 p-4 text-[13px] text-slate" data-rec-empty>
        {data.critical_cells === 0 ? t.dss.recNoCritical : t.dss.recNoSites}
      </p>
    )
  else
    body = (
      <div className="space-y-4" data-rec-view="subdistrict">
        <RecommendNotes data={data} />
        {gap.status === 'ready' ? (
          <GapGridMap data={gap.data} name={name} label={t.dss.recMapLabel.replace('{name}', name)}>
            <SiteLayers data={data} />
          </GapGridMap>
        ) : gap.status === 'error' ? (
          <LoadError retry={gap.retry} />
        ) : (
          <Loading />
        )}
        <RecommendLegend />
        <RecommendTable data={data} />
      </div>
    )

  return (
    <Card
      className="mt-6"
      title={t.dss.recTitleSubdistrict}
      subtitle={t.dss.recSubtitleSubdistrict.replaceAll('{year}', yearText)}
      info={<RecommendInfo data={data} />}
    >
      {body}
    </Card>
  )
}
