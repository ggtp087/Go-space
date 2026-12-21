import { Link } from 'react-router-dom'
import { REC_SITE_COLOR } from '../../config/gapStyle'
import { siteDistrictName, siteSubdistrictName, type RecommendationsResponse } from '../../data/dssRecommend'
import { formatCount } from '../../data/opsCounts'
import { useLanguage } from '../../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../../lib/format'
import { LabelChip } from './DssParts'

/** Bangkok moves by about 0.1 point per site, so it gets one more decimal than a sub-district. */
const BANGKOK_ACCESS_DECIMALS = 2

const th = 'border-b border-line px-2.5 py-2'

/** The "land not checked" note and the assumed park size, shown with every list of sites. */
export function RecommendNotes({ data }: { data: RecommendationsResponse }) {
  const { t } = useLanguage()
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px]" data-rec-notes>
      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">{t.dss.recNote}</span>
      <span className="rounded-full border border-line bg-bg px-2.5 py-1 text-slate" data-rec-assumed>
        {t.dss.recAssumedSize.replace('{size}', formatCount(Math.round(data.assumed_area_sqm)))}
      </span>
    </div>
  )
}

/** The map symbols of the recommended sites. */
export function RecommendLegend() {
  const { t } = useLanguage()
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[12px] text-slate">
      <li className="flex items-center gap-2">
        <span className="flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: REC_SITE_COLOR }} aria-hidden="true">
          1
        </span>
        {t.dss.recLegendSite}
      </li>
      <li className="flex items-center gap-2">
        <span className="h-3 w-4 flex-none rounded-[2px] border-[1.5px]" style={{ borderColor: REC_SITE_COLOR, background: `${REC_SITE_COLOR}1F` }} aria-hidden="true" />
        {t.dss.recLegendArea}
      </li>
    </ul>
  )
}

/**
 * The sites in greedy order with people gained and the before -> after
 * figures, cumulative within the list. The citywide list also names each
 * site's sub-district with its function 1 label.
 */
export function RecommendTable({ data }: { data: RecommendationsResponse }) {
  const { t, language } = useLanguage()
  const citywide = data.scope === 'citywide'
  const arrow = (before: string, after: string) => (
    <span className="whitespace-nowrap">
      {before} <span className="text-mist">→</span> <span className="font-semibold text-ink">{after}</span>
    </span>
  )
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]" data-rec-table={data.scope}>
        <thead>
          <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
            <th scope="col" rowSpan={2} className={`${th} text-right align-bottom`}>{t.dss.recColRank}</th>
            {citywide && <th scope="col" rowSpan={2} className={`${th} text-left align-bottom`}>{t.dss.colSubdistrict}</th>}
            {citywide && <th scope="col" rowSpan={2} className={`${th} text-left align-bottom`}>{t.dss.colLabel}</th>}
            <th scope="col" rowSpan={2} className={`${th} text-right align-bottom`}>{t.dss.recColPeople}</th>
            <th scope="colgroup" colSpan={3} className="border-b border-line px-2.5 pt-2 pb-1 text-center normal-case tracking-normal text-slate" data-rec-cumulative>
              {t.dss.recCumulative}
            </th>
          </tr>
          <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
            <th scope="col" className={`${th} text-right`}>{t.dss.recColAccess}</th>
            <th scope="col" className={`${th} text-right`}>{t.dss.recColBangkok}</th>
            <th scope="col" className={`${th} text-right`}>{t.dss.colShare}</th>
          </tr>
        </thead>
        <tbody>
          {data.sites.map((site) => {
            const neighbours = site.people_gained - site.people_gained_subdistrict
            const name = siteSubdistrictName(site, language)
            return (
              <tr key={site.rank} data-rank={site.rank} className="border-b border-line/60 align-top">
                <td className="px-2.5 py-2 text-right">
                  <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: REC_SITE_COLOR }}>
                    {site.rank}
                  </span>
                </td>
                {citywide && (
                  <td className="px-2.5 py-2">
                    <Link to={`/dss/subdistrict/${site.subdistrict.code}`} className="font-semibold text-ink hover:text-green-700">
                      {name}
                    </Link>{' '}
                    <span className="text-slate">({siteDistrictName(site, language)})</span>
                  </td>
                )}
                {citywide && (
                  <td className="px-2.5 py-2">
                    <LabelChip label={site.subdistrict.label} />
                  </td>
                )}
                <td className="px-2.5 py-2 text-right tabular-nums">
                  <span className="font-semibold text-ink" data-rec-people>
                    {t.dss.recPeopleGained.replace('{count}', formatCount(Math.round(site.people_gained)))}
                  </span>
                  {Math.round(neighbours) > 0 && (
                    <span className="block text-[11.5px] text-slate">{t.dss.recNeighbours.replace('{count}', formatCount(Math.round(neighbours)))}</span>
                  )}
                </td>
                <td className="px-2.5 py-2 text-right tabular-nums" data-rec-access>
                  {arrow(formatPct(site.subdistrict_access_before, PCT_DECIMALS.access_pct), formatPct(site.subdistrict_access_after, PCT_DECIMALS.access_pct))}
                </td>
                <td className="px-2.5 py-2 text-right tabular-nums">
                  {arrow(formatPct(site.bangkok_access_before, BANGKOK_ACCESS_DECIMALS), formatPct(site.bangkok_access_after, BANGKOK_ACCESS_DECIMALS))}
                </td>
                <td className="px-2.5 py-2 text-right tabular-nums">
                  {arrow(formatPct(site.share_before, PCT_DECIMALS.share_ops_pct), formatPct(site.share_after, PCT_DECIMALS.share_ops_pct))}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
