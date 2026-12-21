import { useState } from 'react'
import { Button } from '../components/ui/Button'
import { Select } from '../components/ui/Select'
import { downloadErrorKind, reportFileName, reportPrintPath, requestReportPdf, type ReportDownloadError, type ReportLanguage, type ReportParams, type ReportScope } from '../data/reports'
import { getAllSubDistrictOptions, getDistrictOptions } from '../data/results'
import { formatYear } from '../i18n/formatYear'
import { useLanguage } from '../i18n/LanguageContext'
import { useArea } from '../state/AreaContext'
import { useAuth } from '../state/AuthContext'
import { useYear } from '../state/YearContext'

type DownloadState = { status: 'idle' } | { status: 'busy' } | { status: 'done'; file: string } | { status: 'error'; kind: ReportDownloadError }

/**
 * Reports: choose the area (sub-district, district or Bangkok), year and
 * language; the preview is the print page itself, and "Download PDF" has
 * the server render that page to an A4 PDF. Starts from the area, year and
 * language selected elsewhere in the app.
 */
export function ReportsPage() {
  const { t, language } = useLanguage()
  const { year: appYear, years } = useYear()
  const area = useArea()
  const { sessionEnded } = useAuth()
  const districts = getDistrictOptions(language)
  const [scope, setScope] = useState<ReportScope>(area.subDistrictId !== 'all' ? 'subdistrict' : area.districtId !== 'all' ? 'district' : 'bangkok')
  const [district, setDistrict] = useState(area.districtId !== 'all' ? area.districtId : districts[0].value)
  const subdistricts = getAllSubDistrictOptions(language).filter((o) => o.parentId === district)
  const [subdistrictChoice, setSubdistrict] = useState(area.subDistrictId !== 'all' ? area.subDistrictId : '')
  // A sub-district of another district (after the district changed) falls back to the first one.
  const subdistrict = subdistricts.some((o) => o.value === subdistrictChoice) ? subdistrictChoice : (subdistricts[0]?.value ?? '')
  const [year, setYear] = useState<number>(appYear)
  const [lang, setLang] = useState<ReportLanguage>(language)
  const [download, setDownload] = useState<DownloadState>({ status: 'idle' })

  const params: ReportParams = { scope, code: scope === 'bangkok' ? 'bangkok' : scope === 'district' ? district : subdistrict, year, lang }
  const r = t.reports

  async function onDownload() {
    setDownload({ status: 'busy' })
    try {
      const blob = await requestReportPdf(params)
      const file = reportFileName(params)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = file
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setDownload({ status: 'done', file })
    } catch (error) {
      const kind = downloadErrorKind(error)
      if (kind === 'session') sessionEnded()
      setDownload({ status: 'error', kind })
    }
  }

  const errorText: Record<ReportDownloadError, string> = {
    busy: r.errBusy,
    rateLimited: r.errRateLimited,
    timeout: r.errTimeout,
    session: r.errFailed,
    failed: r.errFailed,
  }

  return (
    <div className="flex-1 overflow-auto p-10">
      <h1 className="text-2xl font-bold text-ink">{t.pages.reportsTitle}</h1>
      <p className="mt-1.5 max-w-2xl text-[13.5px] text-slate">{t.pages.reportsDescription}</p>

      <div className="mt-6 flex items-start gap-6">
        <form
          className="w-[280px] flex-none space-y-4 rounded-[14px] border border-line bg-card p-5"
          aria-label={r.formTitle}
          onSubmit={(event) => {
            event.preventDefault()
            void onDownload()
          }}
        >
          <p className="text-[14.5px] font-bold text-ink">{r.formTitle}</p>
          <Select
            label={r.formScope}
            value={scope}
            onChange={(e) => setScope(e.target.value as ReportScope)}
            options={[
              { value: 'subdistrict', label: r.scopeSubdistrict },
              { value: 'district', label: r.scopeDistrict },
              { value: 'bangkok', label: r.scopeBangkok },
            ]}
          />
          {scope !== 'bangkok' && <Select label={r.formDistrict} value={district} onChange={(e) => setDistrict(e.target.value)} options={districts} />}
          {scope === 'subdistrict' && <Select label={r.formSubdistrict} value={subdistrict} onChange={(e) => setSubdistrict(e.target.value)} options={subdistricts} />}
          <Select label={r.formYear} value={String(year)} onChange={(e) => setYear(Number(e.target.value))} options={years.map((y) => ({ value: String(y), label: formatYear(y, language) }))} />
          <Select
            label={r.formLanguage}
            value={lang}
            onChange={(e) => setLang(e.target.value as ReportLanguage)}
            options={[
              { value: 'en', label: r.langEn },
              { value: 'th', label: r.langTh },
            ]}
          />
          <Button type="submit" fullWidth disabled={download.status === 'busy'} aria-busy={download.status === 'busy'}>
            {r.download}
          </Button>
          <div aria-live="polite" className="min-h-[18px] text-[12.5px]" data-download-status={download.status}>
            {download.status === 'busy' && <p className="text-slate">{r.downloading}</p>}
            {download.status === 'done' && <p className="text-green-700">{r.downloaded.replace('{file}', download.file)}</p>}
            {download.status === 'error' && (
              <p role="alert" className="text-red-700">
                {errorText[download.kind]}
              </p>
            )}
          </div>
        </form>

        <div className="min-w-0 flex-1">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <p className="text-[14.5px] font-bold text-ink">{r.previewTitle}</p>
            <p className="text-[12px] text-mist">{r.previewNote}</p>
          </div>
          <iframe
            key={reportPrintPath(params)}
            title={r.previewLabel}
            src={reportPrintPath(params)}
            className="h-[1000px] w-full rounded-[14px] border border-line bg-[#e5e7eb]"
            data-report-preview
          />
        </div>
      </div>
    </div>
  )
}
