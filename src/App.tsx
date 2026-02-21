import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import './App.css'
import roadmapDataJson from './data/roadmap-data.json'

type TimeframeMode = 'quarter' | 'year'

type ReferenceLink = {
  label: string
  key: string | null
}

type RoadmapEpic = {
  issueType: string
  issueKey: string
  epicName: string
  summary: string
  loe: string
  visibility: string
  piNumber: string
  team: string
  engineeringDivision: string
  plannedRaw: string
  sprintId: string
  sprintSuffix: string
  sprintOrder: number
  parentLink: ReferenceLink | null
  programLink: ReferenceLink | null
  betLink: ReferenceLink | null
}

type RoadmapSprint = {
  sprintId: string
  label: string
  startDate: string
  endDate: string
  order: number
}

type RoadmapData = {
  pi: string
  teams: string[]
  sprints: RoadmapSprint[]
  epics: RoadmapEpic[]
  source: {
    filteredRowCount: number
  }
}

type TimelineColumn = {
  id: string
  label: string
  subLabel: string
}

type DragSession = {
  issueKey: string
  team: string
}

const roadmapData = roadmapDataJson as RoadmapData

const BACKLOG_COLUMN_ID = 'BACKLOG'
const DEFAULT_DRAG_HINT =
  'Drag any epic to another sprint cell to reschedule. Year view drops snap to the first sprint in that month.'

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

const FULL_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

const MONTH_LABEL_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  timeZone: 'UTC',
})

function parseIsoDate(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00Z`)
}

function formatDateRange(startIso: string, endIso: string): string {
  const startDate = parseIsoDate(startIso)
  const endDate = parseIsoDate(endIso)
  return `${SHORT_DATE_FORMATTER.format(startDate)} - ${SHORT_DATE_FORMATTER.format(endDate)}`
}

function sanitizeBaseUrl(baseUrl: string | undefined, fallback: string): string {
  const trimmed = (baseUrl || fallback).trim()
  return trimmed.replace(/\/+$/, '')
}

function toVisibilityToken(visibility: string): string {
  const normalized = visibility.toLowerCase()
  if (normalized.includes('customer')) {
    return 'customer'
  }
  if (normalized.includes('service')) {
    return 'services'
  }
  return 'tech'
}

function toSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  return slug || 'all'
}

function csvEscape(value: string): string {
  const escaped = value.replace(/"/g, '""')
  return `"${escaped}"`
}

function downloadDataUrl(dataUrl: string, fileName: string): void {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = fileName
  link.click()
}

function downloadText(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  downloadDataUrl(url, fileName)
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function getImageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.width, height: image.height })
    image.onerror = () => reject(new Error('Could not read exported image dimensions'))
    image.src = dataUrl
  })
}

function buildQuarterColumns(sprints: RoadmapSprint[]): TimelineColumn[] {
  const sorted = [...sprints].sort((a, b) => a.order - b.order)

  const sprintColumns = sorted.map((sprint) => ({
    id: sprint.sprintId,
    label: sprint.label,
    subLabel: formatDateRange(sprint.startDate, sprint.endDate),
  }))

  return [
    ...sprintColumns,
    {
      id: BACKLOG_COLUMN_ID,
      label: 'Backlog',
      subLabel: 'No sprint assigned',
    },
  ]
}

function buildYearColumns(year: number): TimelineColumn[] {
  const monthColumns = Array.from({ length: 12 }, (_, monthIndex) => {
    const monthDate = new Date(Date.UTC(year, monthIndex, 1))
    const monthId = `${year}-${`${monthIndex + 1}`.padStart(2, '0')}`

    return {
      id: monthId,
      label: MONTH_LABEL_FORMATTER.format(monthDate),
      subLabel: `${year}`,
    }
  })

  return [
    ...monthColumns,
    {
      id: BACKLOG_COLUMN_ID,
      label: 'Backlog',
      subLabel: 'No sprint assigned',
    },
  ]
}

function epicBelongsInColumn(
  epic: RoadmapEpic,
  mode: TimeframeMode,
  sprintMonthById: Map<string, string>,
): string {
  if (mode === 'quarter') {
    return epic.sprintId === 'TBD' ? BACKLOG_COLUMN_ID : epic.sprintId
  }

  if (epic.sprintId === 'TBD') {
    return BACKLOG_COLUMN_ID
  }

  return sprintMonthById.get(epic.sprintId) || BACKLOG_COLUMN_ID
}

const jiraBaseUrl = sanitizeBaseUrl(
  import.meta.env.VITE_JIRA_BASE_URL,
  'https://your-domain.atlassian.net',
)

const confluenceBaseUrl = sanitizeBaseUrl(
  import.meta.env.VITE_CONFLUENCE_BASE_URL,
  jiraBaseUrl,
)

function buildJiraIssueUrl(issueKey: string): string {
  return `${jiraBaseUrl}/browse/${encodeURIComponent(issueKey)}`
}

function buildConfluenceUrl(link: ReferenceLink): string {
  const searchQuery = link.key || link.label
  return `${confluenceBaseUrl}/wiki/search?text=${encodeURIComponent(searchQuery)}`
}

const sortedSprints = [...roadmapData.sprints].sort((a, b) => a.order - b.order)
const primaryYear = sortedSprints[0]
  ? parseIsoDate(sortedSprints[0].startDate).getUTCFullYear()
  : new Date().getUTCFullYear()
const sprintMonthById = new Map(
  roadmapData.sprints.map((sprint) => [sprint.sprintId, sprint.startDate.slice(0, 7)]),
)
const sprintOrderById = new Map(sortedSprints.map((sprint, index) => [sprint.sprintId, index]))
const sprintSuffixById = new Map(
  sortedSprints.map((sprint) => [sprint.sprintId, sprint.sprintId.split('.')[1] || '']),
)
const sprintById = new Map(sortedSprints.map((sprint) => [sprint.sprintId, sprint]))
const monthToSprintIds = new Map<string, string[]>()
for (const sprint of sortedSprints) {
  const monthId = sprint.startDate.slice(0, 7)
  const list = monthToSprintIds.get(monthId) || []
  list.push(sprint.sprintId)
  monthToSprintIds.set(monthId, list)
}
const quarterColumns = buildQuarterColumns(roadmapData.sprints)
const yearColumns = buildYearColumns(primaryYear)
const originalSprintByIssueKey = new Map(roadmapData.epics.map((epic) => [epic.issueKey, epic.sprintId]))

function resolveSprintForDrop(
  columnId: string,
  mode: TimeframeMode,
  currentSprintId: string,
): string | null {
  if (columnId === BACKLOG_COLUMN_ID) {
    return 'TBD'
  }

  if (mode === 'quarter') {
    return sprintById.has(columnId) ? columnId : null
  }

  const monthSprints = monthToSprintIds.get(columnId)
  if (!monthSprints || monthSprints.length === 0) {
    return null
  }

  if (currentSprintId !== 'TBD' && monthSprints.includes(currentSprintId)) {
    return currentSprintId
  }

  return monthSprints[0]
}

function App() {
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTeam, setSelectedTeam] = useState<string>('ALL')
  const [timeframeMode, setTimeframeMode] = useState<TimeframeMode>('quarter')
  const [activeEpicIssueKey, setActiveEpicIssueKey] = useState<string | null>(null)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const [epicSprintOverrides, setEpicSprintOverrides] = useState<Record<string, string>>({})
  const [dragSession, setDragSession] = useState<DragSession | null>(null)
  const [dropTargetCell, setDropTargetCell] = useState<string | null>(null)
  const [dragHint, setDragHint] = useState(DEFAULT_DRAG_HINT)
  const [exportStatus, setExportStatus] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const timelineGridRef = useRef<HTMLDivElement | null>(null)
  const dragHintTimerRef = useRef<number | null>(null)

  const params = new URLSearchParams(window.location.search)
  const isEmbedMode = params.get('embed') === '1' || params.get('mode') === 'embed'

  const activeColumns = timeframeMode === 'quarter' ? quarterColumns : yearColumns

  const effectiveEpics = useMemo(() => {
    return roadmapData.epics.map((epic) => {
      const overrideSprintId = epicSprintOverrides[epic.issueKey]
      if (!overrideSprintId || overrideSprintId === epic.sprintId) {
        return epic
      }

      const resolvedOrder = sprintOrderById.get(overrideSprintId) ?? 999
      const resolvedSuffix =
        overrideSprintId === 'TBD'
          ? 'TBD'
          : sprintSuffixById.get(overrideSprintId) || overrideSprintId.split('.')[1] || epic.sprintSuffix

      return {
        ...epic,
        sprintId: overrideSprintId,
        sprintOrder: resolvedOrder,
        sprintSuffix: resolvedSuffix,
        plannedRaw:
          overrideSprintId === 'TBD'
            ? 'TBD (Rescheduled in UI)'
            : `${overrideSprintId} (Rescheduled in UI)`,
      }
    })
  }, [epicSprintOverrides])

  const filteredEpics = useMemo(() => {
    const searchText = searchQuery.trim().toLowerCase()

    return effectiveEpics.filter((epic) => {
      if (selectedTeam !== 'ALL' && epic.team !== selectedTeam) {
        return false
      }

      if (!searchText) {
        return true
      }

      return [epic.issueKey, epic.epicName, epic.summary].some((value) =>
        value.toLowerCase().includes(searchText),
      )
    })
  }, [effectiveEpics, searchQuery, selectedTeam])

  const effectiveEpicByIssueKey = useMemo(() => {
    return new Map(effectiveEpics.map((epic) => [epic.issueKey, epic]))
  }, [effectiveEpics])

  const activeEpic = activeEpicIssueKey ? (effectiveEpicByIssueKey.get(activeEpicIssueKey) ?? null) : null

  const displayedTeams = useMemo(() => {
    if (selectedTeam === 'ALL') {
      return roadmapData.teams
    }

    return roadmapData.teams.filter((team) => team === selectedTeam)
  }, [selectedTeam])

  const epicGrid = useMemo(() => {
    const byTeam = new Map<string, Map<string, RoadmapEpic[]>>()
    const availableColumnIds = new Set(activeColumns.map((column) => column.id))

    for (const team of displayedTeams) {
      byTeam.set(team, new Map())
    }

    for (const epic of filteredEpics) {
      if (!byTeam.has(epic.team)) {
        continue
      }

      const preferredColumnId = epicBelongsInColumn(epic, timeframeMode, sprintMonthById)
      const targetColumnId = availableColumnIds.has(preferredColumnId)
        ? preferredColumnId
        : BACKLOG_COLUMN_ID

      const teamColumns = byTeam.get(epic.team)
      if (!teamColumns) {
        continue
      }

      const currentEpics = teamColumns.get(targetColumnId) || []
      currentEpics.push(epic)
      teamColumns.set(targetColumnId, currentEpics)
    }

    for (const teamColumns of byTeam.values()) {
      for (const [columnId, epics] of teamColumns.entries()) {
        const sorted = [...epics].sort((a, b) => {
          if (a.sprintOrder !== b.sprintOrder) {
            return a.sprintOrder - b.sprintOrder
          }

          return a.issueKey.localeCompare(b.issueKey)
        })
        teamColumns.set(columnId, sorted)
      }
    }

    return byTeam
  }, [activeColumns, displayedTeams, filteredEpics, timeframeMode])

  useEffect(() => {
    if (!activeEpic) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveEpicIssueKey(null)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeEpic])

  useEffect(() => {
    return () => {
      if (dragHintTimerRef.current !== null) {
        window.clearTimeout(dragHintTimerRef.current)
      }
    }
  }, [])

  const scheduledEpicCount = filteredEpics.filter((epic) => epic.sprintId !== 'TBD').length
  const rescheduledCount = Object.keys(epicSprintOverrides).length

  const current = new URL(window.location.href)
  current.searchParams.set('embed', '1')
  const embedUrl = current.toString()

  const iframeSnippet = `<iframe src="${embedUrl}" width="100%" height="980" style="border:0;" allowfullscreen></iframe>`

  const exportBaseName = useMemo(() => {
    const modePart = timeframeMode === 'quarter' ? 'pi-quarter' : 'year'
    const teamPart = selectedTeam === 'ALL' ? 'all-teams' : toSlug(selectedTeam)
    const searchPart = searchQuery.trim() ? toSlug(searchQuery).slice(0, 32) : 'all'
    return `roadmap-${modePart}-${teamPart}-${searchPart}`
  }, [searchQuery, selectedTeam, timeframeMode])

  const selectedEpicSprint =
    activeEpic && activeEpic.sprintId !== 'TBD' ? (sprintById.get(activeEpic.sprintId) ?? null) : null

  const showDragHint = (message: string) => {
    setDragHint(message)
    if (dragHintTimerRef.current !== null) {
      window.clearTimeout(dragHintTimerRef.current)
    }
    dragHintTimerRef.current = window.setTimeout(() => {
      setDragHint(DEFAULT_DRAG_HINT)
      dragHintTimerRef.current = null
    }, 2400)
  }

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(iframeSnippet)
      setCopyStatus('copied')
      window.setTimeout(() => setCopyStatus('idle'), 1800)
    } catch {
      setCopyStatus('error')
      window.setTimeout(() => setCopyStatus('idle'), 2000)
    }
  }

  const handleEpicDragStart = (issueKey: string, team: string) => {
    setDragSession({ issueKey, team })
    setDropTargetCell(null)
  }

  const handleEpicDragEnd = () => {
    setDragSession(null)
    setDropTargetCell(null)
  }

  const handleCellDragOver = (event: DragEvent<HTMLDivElement>, team: string, columnId: string) => {
    if (!dragSession) {
      return
    }

    event.preventDefault()

    if (dragSession.team !== team) {
      event.dataTransfer.dropEffect = 'none'
      setDropTargetCell(null)
      return
    }

    event.dataTransfer.dropEffect = 'move'
    const nextCell = `${team}:${columnId}`
    if (nextCell !== dropTargetCell) {
      setDropTargetCell(nextCell)
    }
  }

  const handleCellDragLeave = (cellKey: string) => {
    if (dropTargetCell === cellKey) {
      setDropTargetCell(null)
    }
  }

  const handleCellDrop = (event: DragEvent<HTMLDivElement>, team: string, columnId: string) => {
    event.preventDefault()

    if (!dragSession) {
      return
    }

    const { issueKey, team: sourceTeam } = dragSession
    setDragSession(null)
    setDropTargetCell(null)

    if (sourceTeam !== team) {
      showDragHint('Rescheduling only changes sprint timing. Team moves are disabled.')
      return
    }

    const epic = effectiveEpicByIssueKey.get(issueKey)
    if (!epic) {
      showDragHint('Could not find epic for drop target.')
      return
    }

    const targetSprintId = resolveSprintForDrop(columnId, timeframeMode, epic.sprintId)
    if (!targetSprintId) {
      showDragHint('That month has no PI14 sprint. Drop into an active sprint month or Backlog.')
      return
    }

    if (targetSprintId === epic.sprintId) {
      showDragHint(`${epic.issueKey} is already in ${targetSprintId === 'TBD' ? 'Backlog' : targetSprintId}.`)
      return
    }

    setEpicSprintOverrides((currentOverrides) => {
      const next = { ...currentOverrides }
      const originalSprintId = originalSprintByIssueKey.get(issueKey) || 'TBD'

      if (targetSprintId === originalSprintId) {
        delete next[issueKey]
      } else {
        next[issueKey] = targetSprintId
      }

      return next
    })

    setActiveEpicIssueKey(issueKey)
    showDragHint(`Rescheduled ${issueKey} to ${targetSprintId === 'TBD' ? 'Backlog' : targetSprintId}.`)
  }

  const clearReschedules = () => {
    setEpicSprintOverrides({})
    showDragHint('Cleared all local reschedules and restored spreadsheet timing.')
  }

  const captureTimelineImage = async () => {
    const node = timelineGridRef.current
    if (!node) {
      throw new Error('Timeline view is not ready for export')
    }

    const { toPng } = await import('html-to-image')

    return toPng(node, {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: '#f3f9f9',
    })
  }

  const handleExportPng = async () => {
    setIsExporting(true)
    setExportStatus('Generating PNG...')

    try {
      const dataUrl = await captureTimelineImage()
      downloadDataUrl(dataUrl, `${exportBaseName}.png`)
      setExportStatus('PNG exported.')
    } catch {
      setExportStatus('PNG export failed.')
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportPdf = async () => {
    setIsExporting(true)
    setExportStatus('Generating PDF...')

    try {
      const dataUrl = await captureTimelineImage()
      const { jsPDF } = await import('jspdf')
      const { width, height } = await getImageSize(dataUrl)
      const orientation: 'portrait' | 'landscape' = width >= height ? 'landscape' : 'portrait'
      const pdf = new jsPDF({
        orientation,
        unit: 'px',
        format: [width, height],
      })

      pdf.addImage(dataUrl, 'PNG', 0, 0, width, height, undefined, 'FAST')
      pdf.save(`${exportBaseName}.pdf`)
      setExportStatus('PDF exported.')
    } catch {
      setExportStatus('PDF export failed.')
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportCsv = () => {
    setExportStatus('Building CSV...')

    const headers = [
      'Issue Key',
      'Epic Name',
      'Summary',
      'Team',
      'Sprint',
      'LOE',
      'Visibility',
      'Parent Link',
      'Program Link',
      'Bet Link',
      'Jira URL',
    ]

    const rows = filteredEpics.map((epic) => [
      epic.issueKey,
      epic.epicName,
      epic.summary,
      epic.team,
      epic.sprintId,
      epic.loe,
      epic.visibility,
      epic.parentLink?.label || '',
      epic.programLink?.label || '',
      epic.betLink?.label || '',
      buildJiraIssueUrl(epic.issueKey),
    ])

    const csvContent = [headers, ...rows]
      .map((row) => row.map((value) => csvEscape(String(value))).join(','))
      .join('\n')

    downloadText(csvContent, `${exportBaseName}.csv`, 'text/csv;charset=utf-8')
    setExportStatus('CSV exported.')
  }

  return (
    <div className={`roadmap-app ${isEmbedMode ? 'is-embed' : ''}`}>
      <div className="aurora" aria-hidden="true" />

      {!isEmbedMode && (
        <header className="app-header">
          <div>
            <p className="eyebrow">Data Delivery Roadmap</p>
            <h1>PI14 Roadmap Timeline</h1>
            <p className="subtitle">
              Source is filtered to <strong>Above Team&apos;s Snap Line</strong> epics and mapped by sprint
              cadence from <strong>Monday, Feb 23, 2026</strong>.
            </p>
          </div>

          <div className="header-controls">
            <div className="mode-toggle" role="group" aria-label="Timeline scope">
              <button
                type="button"
                className={timeframeMode === 'quarter' ? 'is-active' : ''}
                onClick={() => setTimeframeMode('quarter')}
              >
                Quarter (PI)
              </button>
              <button
                type="button"
                className={timeframeMode === 'year' ? 'is-active' : ''}
                onClick={() => setTimeframeMode('year')}
              >
                Year
              </button>
            </div>

            <label className="team-filter">
              <span>Team</span>
              <select value={selectedTeam} onChange={(event) => setSelectedTeam(event.target.value)}>
                <option value="ALL">All teams</option>
                {roadmapData.teams.map((team) => (
                  <option key={team} value={team}>
                    {team}
                  </option>
                ))}
              </select>
            </label>

            <label className="search-filter">
              <span>Search</span>
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Epic name, summary, issue key"
              />
            </label>
          </div>

          <div className="stats-row">
            <p>
              Showing <strong>{filteredEpics.length}</strong> of{' '}
              <strong>{roadmapData.source.filteredRowCount}</strong> epics
            </p>
            <p>
              Scheduled: <strong>{scheduledEpicCount}</strong>
            </p>
            <p>
              Teams: <strong>{displayedTeams.length}</strong>
            </p>
            <p>
              Rescheduled: <strong>{rescheduledCount}</strong>
            </p>
          </div>

          <div className="tooling-row">
            <div className="embed-box">
              <p>Embed in Confluence iframe macro</p>
              <code>{iframeSnippet}</code>
              <button type="button" onClick={handleCopySnippet}>
                {copyStatus === 'copied'
                  ? 'Copied'
                  : copyStatus === 'error'
                    ? 'Clipboard blocked'
                    : 'Copy embed snippet'}
              </button>
            </div>

            <div className="interaction-box">
              <p>Rescheduling</p>
              <span>{dragHint}</span>
              <button type="button" onClick={clearReschedules} disabled={rescheduledCount === 0}>
                Reset reschedules
              </button>
            </div>

            <div className="export-box">
              <p>Export Active View</p>
              <span>Exports include your active team filter, search query, and local reschedules.</span>
              <div className="export-actions">
                <button type="button" onClick={handleExportPng} disabled={isExporting}>
                  Export PNG
                </button>
                <button type="button" onClick={handleExportPdf} disabled={isExporting}>
                  Export PDF
                </button>
                <button type="button" onClick={handleExportCsv} disabled={isExporting}>
                  Export CSV
                </button>
              </div>
              {exportStatus && <small>{exportStatus}</small>}
            </div>
          </div>
        </header>
      )}

      <main className="timeline-shell" aria-label="Roadmap timeline">
        <div
          ref={timelineGridRef}
          className="timeline-grid"
          style={{
            gridTemplateColumns: `minmax(210px, 260px) repeat(${activeColumns.length}, minmax(220px, 1fr))`,
          }}
        >
          <div className="grid-head team-head">Team</div>
          {activeColumns.map((column) => (
            <div key={column.id} className="grid-head">
              <strong>{column.label}</strong>
              <span>{column.subLabel}</span>
            </div>
          ))}

          {displayedTeams.map((team, teamIndex) => (
            <TeamTimelineRow
              key={team}
              team={team}
              teamIndex={teamIndex}
              columns={activeColumns}
              teamEpics={epicGrid.get(team) || new Map()}
              draggingIssueKey={dragSession?.issueKey || null}
              dragTeam={dragSession?.team || null}
              dropTargetCell={dropTargetCell}
              onEpicClick={setActiveEpicIssueKey}
              onEpicDragStart={handleEpicDragStart}
              onEpicDragEnd={handleEpicDragEnd}
              onCellDragOver={handleCellDragOver}
              onCellDragLeave={handleCellDragLeave}
              onCellDrop={handleCellDrop}
            />
          ))}
        </div>
      </main>

      {activeEpic && (
        <div className="epic-panel-backdrop" onClick={() => setActiveEpicIssueKey(null)}>
          <aside
            className="epic-panel"
            role="dialog"
            aria-modal="true"
            aria-label={`Epic details for ${activeEpic.epicName}`}
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className="panel-close" onClick={() => setActiveEpicIssueKey(null)}>
              Close
            </button>

            <p className="panel-kicker">Epic Details</p>
            <h2>{activeEpic.epicName}</h2>

            <div className="detail-grid">
              <div>
                <span>Issue Key</span>
                <a href={buildJiraIssueUrl(activeEpic.issueKey)} target="_blank" rel="noreferrer">
                  {activeEpic.issueKey}
                </a>
              </div>
              <div>
                <span>Team</span>
                <p>{activeEpic.team}</p>
              </div>
              <div>
                <span>Sprint</span>
                <p>{activeEpic.sprintId === 'TBD' ? 'Backlog / TBD' : activeEpic.sprintId}</p>
              </div>
              <div>
                <span>LOE</span>
                <p>{activeEpic.loe || 'N/A'}</p>
              </div>
              <div>
                <span>Visibility</span>
                <p>{activeEpic.visibility || 'N/A'}</p>
              </div>
              <div>
                <span>Sprint Window</span>
                <p>
                  {selectedEpicSprint
                    ? `${FULL_DATE_FORMATTER.format(parseIsoDate(selectedEpicSprint.startDate))} - ${FULL_DATE_FORMATTER.format(parseIsoDate(selectedEpicSprint.endDate))}`
                    : 'No sprint scheduled'}
                </p>
              </div>
              <div>
                <span>Schedule Source</span>
                <p>{epicSprintOverrides[activeEpic.issueKey] ? 'Rescheduled in this view' : 'Spreadsheet value'}</p>
              </div>
            </div>

            <p className="panel-summary">{activeEpic.summary}</p>

            <div className="link-stack">
              <LinkCard title="Parent Link" link={activeEpic.parentLink} />
              <LinkCard title="Program Link" link={activeEpic.programLink} />
              <LinkCard title="Bet Link" link={activeEpic.betLink} />
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

type TeamTimelineRowProps = {
  team: string
  teamIndex: number
  columns: TimelineColumn[]
  teamEpics: Map<string, RoadmapEpic[]>
  draggingIssueKey: string | null
  dragTeam: string | null
  dropTargetCell: string | null
  onEpicClick: (issueKey: string) => void
  onEpicDragStart: (issueKey: string, team: string) => void
  onEpicDragEnd: () => void
  onCellDragOver: (event: DragEvent<HTMLDivElement>, team: string, columnId: string) => void
  onCellDragLeave: (cellKey: string) => void
  onCellDrop: (event: DragEvent<HTMLDivElement>, team: string, columnId: string) => void
}

function TeamTimelineRow({
  team,
  teamIndex,
  columns,
  teamEpics,
  draggingIssueKey,
  dragTeam,
  dropTargetCell,
  onEpicClick,
  onEpicDragStart,
  onEpicDragEnd,
  onCellDragOver,
  onCellDragLeave,
  onCellDrop,
}: TeamTimelineRowProps) {
  return (
    <>
      <div className="team-cell" style={{ animationDelay: `${teamIndex * 65}ms` }}>
        <p>{team}</p>
        <span>{Array.from(teamEpics.values()).flat().length} epics</span>
      </div>

      {columns.map((column, columnIndex) => {
        const epics = teamEpics.get(column.id) || []
        const cellKey = `${team}:${column.id}`
        const isDropTarget = dropTargetCell === cellKey
        const isDropDisabled = dragTeam !== null && dragTeam !== team

        return (
          <div
            key={`${team}-${column.id}`}
            className={`timeline-cell ${isDropTarget ? 'is-drop-target' : ''} ${isDropDisabled ? 'is-drop-disabled' : ''}`}
            style={{ animationDelay: `${teamIndex * 65 + columnIndex * 12}ms` }}
            onDragOver={(event) => onCellDragOver(event, team, column.id)}
            onDragLeave={() => onCellDragLeave(cellKey)}
            onDrop={(event) => onCellDrop(event, team, column.id)}
          >
            {epics.map((epic) => {
              const visibilityToken = toVisibilityToken(epic.visibility)
              const isDragging = draggingIssueKey === epic.issueKey

              return (
                <button
                  type="button"
                  key={epic.issueKey}
                  draggable
                  className={`epic-card visibility-${visibilityToken} ${isDragging ? 'is-dragging' : ''}`}
                  onClick={() => onEpicClick(epic.issueKey)}
                  onDragStart={(event) => {
                    event.dataTransfer.setData('text/plain', epic.issueKey)
                    event.dataTransfer.effectAllowed = 'move'
                    onEpicDragStart(epic.issueKey, epic.team)
                  }}
                  onDragEnd={onEpicDragEnd}
                  title={epic.summary}
                >
                  <span className="epic-issue">{epic.issueKey}</span>
                  <strong>{epic.epicName}</strong>
                  <span className="epic-meta">{epic.loe || 'Unscoped'}</span>
                </button>
              )
            })}
          </div>
        )
      })}
    </>
  )
}

type LinkCardProps = {
  title: string
  link: ReferenceLink | null
}

function LinkCard({ title, link }: LinkCardProps) {
  if (!link) {
    return (
      <div className="link-card is-empty">
        <span>{title}</span>
        <p>No linked page</p>
      </div>
    )
  }

  return (
    <a href={buildConfluenceUrl(link)} target="_blank" rel="noreferrer" className="link-card">
      <span>{title}</span>
      <strong>{link.key || 'Open in Confluence'}</strong>
      <p>{link.label}</p>
    </a>
  )
}

export default App
