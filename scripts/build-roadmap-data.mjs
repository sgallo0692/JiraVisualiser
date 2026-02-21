#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import XLSX from 'xlsx'

const SNAP_LINE_COLUMN = "Epic's Snap Line Position for PI"
const SNAP_LINE_INCLUDE_VALUE = "Above Team's Snap Line"

const PI14_SPRINT_ORDER = ['1', '2', '3', '4', '5', 'IP']
const PI14_START_DATE = new Date('2026-02-23T00:00:00')

function addDays(date, days) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function formatIsoDate(date) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseSheetDate(raw) {
  const match = String(raw).match(/(\d{2})-([A-Za-z]{3})-(\d{4})/)
  if (!match) {
    return null
  }

  const monthLookup = {
    Jan: 0,
    Feb: 1,
    Mar: 2,
    Apr: 3,
    May: 4,
    Jun: 5,
    Jul: 6,
    Aug: 7,
    Sep: 8,
    Oct: 9,
    Nov: 10,
    Dec: 11,
  }

  const day = Number(match[1])
  const month = monthLookup[match[2]]
  const year = Number(match[3])

  if (month === undefined) {
    return null
  }

  return `${year}-${`${month + 1}`.padStart(2, '0')}-${`${day}`.padStart(2, '0')}`
}

function normalizeSprint(plannedSprintRaw) {
  const planned = String(plannedSprintRaw || '').trim()
  if (!planned || planned.toUpperCase() === 'TBD') {
    return {
      sprintId: 'TBD',
      piId: 'PI14',
      sprintSuffix: 'TBD',
      plannedRaw: planned || 'TBD',
      sprintEndHint: null,
    }
  }

  const sprintMatch = planned.match(/PI-(\d+)\.(IP|\d+)/i)
  const endHintMatch = planned.match(/Sprint end\s+([0-9]{2}-[A-Za-z]{3}-[0-9]{4})/i)

  if (!sprintMatch) {
    return {
      sprintId: 'TBD',
      piId: 'PI14',
      sprintSuffix: 'TBD',
      plannedRaw: planned,
      sprintEndHint: endHintMatch ? parseSheetDate(endHintMatch[1]) : null,
    }
  }

  const piNumber = sprintMatch[1]
  const sprintSuffix = sprintMatch[2].toUpperCase()

  return {
    sprintId: `PI${piNumber}.${sprintSuffix}`,
    piId: `PI${piNumber}`,
    sprintSuffix,
    plannedRaw: planned,
    sprintEndHint: endHintMatch ? parseSheetDate(endHintMatch[1]) : null,
  }
}

function parseReference(value) {
  const label = String(value || '').trim()
  if (!label) {
    return null
  }

  const keyMatch = label.match(/[A-Z]+-\d+/)

  return {
    label,
    key: keyMatch ? keyMatch[0] : null,
  }
}

function buildPi14SprintDefinitions(endHintsBySprint) {
  return PI14_SPRINT_ORDER.map((suffix, index) => {
    const sprintId = `PI14.${suffix}`
    const startDate = addDays(PI14_START_DATE, index * 14)
    const fallbackEndDate = addDays(startDate, 13)

    return {
      sprintId,
      label: sprintId,
      startDate: formatIsoDate(startDate),
      endDate: endHintsBySprint[sprintId] || formatIsoDate(fallbackEndDate),
      order: index,
    }
  })
}

function main() {
  const inputPath = process.argv[2]
    ? path.resolve(process.cwd(), process.argv[2])
    : path.resolve(process.cwd(), 'data/roadmap-source.xlsx')

  const outputPath = process.argv[3]
    ? path.resolve(process.cwd(), process.argv[3])
    : path.resolve(process.cwd(), 'src/data/roadmap-data.json')

  if (!fs.existsSync(inputPath)) {
    console.error(`Input spreadsheet not found: ${inputPath}`)
    process.exit(1)
  }

  const workbook = XLSX.readFile(inputPath)
  const firstSheetName = workbook.SheetNames[0]
  const worksheet = workbook.Sheets[firstSheetName]

  const rows = XLSX.utils.sheet_to_json(worksheet, {
    defval: '',
    raw: false,
  })

  const filteredRows = rows.filter(
    (row) => String(row[SNAP_LINE_COLUMN] || '').trim() === SNAP_LINE_INCLUDE_VALUE,
  )

  const sprintEndHints = {}

  const epics = filteredRows.map((row) => {
    const normalizedSprint = normalizeSprint(row['Planned Sprint / Date for Delivery'])

    if (normalizedSprint.sprintId !== 'TBD' && normalizedSprint.sprintEndHint) {
      sprintEndHints[normalizedSprint.sprintId] = normalizedSprint.sprintEndHint
    }

    return {
      issueType: String(row['Issue type'] || '').trim(),
      issueKey: String(row['Issue key'] || '').trim(),
      epicName: String(row['Epic name'] || '').trim(),
      summary: String(row['Summary'] || '').trim(),
      loe: String(row['LOE'] || '').trim(),
      visibility: String(row['Visibility'] || '').trim(),
      piNumber: String(row['PI Number'] || '').trim(),
      team: String(row['Team Assigned'] || '').trim(),
      engineeringDivision: String(row['Eng Div'] || '').trim(),
      plannedRaw: normalizedSprint.plannedRaw,
      sprintId: normalizedSprint.sprintId,
      sprintSuffix: normalizedSprint.sprintSuffix,
      sprintOrder: PI14_SPRINT_ORDER.indexOf(normalizedSprint.sprintSuffix),
      parentLink: parseReference(row['Parent Epic Link']),
      programLink: parseReference(row['Program Link']),
      betLink: parseReference(row['Bet Link']),
    }
  })

  epics.sort((a, b) => {
    if (a.team !== b.team) {
      return a.team.localeCompare(b.team)
    }

    const sprintA = a.sprintOrder === -1 ? Number.POSITIVE_INFINITY : a.sprintOrder
    const sprintB = b.sprintOrder === -1 ? Number.POSITIVE_INFINITY : b.sprintOrder

    if (sprintA !== sprintB) {
      return sprintA - sprintB
    }

    return a.issueKey.localeCompare(b.issueKey)
  })

  const teams = [...new Set(epics.map((epic) => epic.team))]
  const sprints = buildPi14SprintDefinitions(sprintEndHints)

  const output = {
    generatedAt: new Date().toISOString(),
    source: {
      fileName: path.basename(inputPath),
      sheetName: firstSheetName,
      rowCount: rows.length,
      filteredRowCount: epics.length,
      filteredBy: {
        column: SNAP_LINE_COLUMN,
        includeValue: SNAP_LINE_INCLUDE_VALUE,
      },
    },
    pi: 'PI14',
    sprints,
    teams,
    epics,
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`)

  console.log(`Roadmap data written to: ${outputPath}`)
  console.log(`Included epics: ${epics.length}`)
}

main()
