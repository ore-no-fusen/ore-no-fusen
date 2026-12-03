const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
const cellPattern = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi
const numberHeading = /^(?:No\.?|番号)$/i

function label(cell) {
  return cell[2].replace(/<[^>]+>/g, '').trim()
}

function markNumberCell(cell) {
  return cell.replace(/^<(th|td)\b/i, '$& data-row-no')
}

function numberTable(table) {
  const rows = [...table.matchAll(rowPattern)]
  if (!rows.length) return table

  const head = /<thead\b[^>]*>([\s\S]*?)<\/thead>/i.exec(table)
  const headerRows = head
    ? rows.filter(row => row.index >= head.index && row.index < head.index + head[0].length)
    : rows.filter((row, index) => index === 0 && /^\s*<th\b/i.test(row[1]))
  const firstHeader = headerRows[0]
  const headers = new Map(headerRows.map(row => [row.index, row]))
  const numberIndex = firstHeader
    ? [...firstHeader[1].matchAll(cellPattern)].findIndex(cell => numberHeading.test(label(cell)))
    : -1
  const insertedNumber = numberIndex < 0
  const headerSpan = headerRows.length > 1 ? ` rowspan="${headerRows.length}"` : ''
  let rowNo = 0
  let columns = 1
  const numbered = table.replace(rowPattern, (row, contents, offset) => {
    const cells = [...contents.matchAll(cellPattern)]
    const header = headers.has(offset)
    const opening = row.slice(0, row.indexOf('>') + 1)
    if (header && offset === firstHeader.index) {
      columns = cells.reduce((sum, cell) => sum + Number(cell[0].match(/\bcolspan=["']?(\d+)/i)?.[1] ?? 1), 0)
      if (insertedNumber) return opening + `<th scope="col" data-row-no${headerSpan}>No</th>` + contents + '</tr>'
    }
    if (!header && cells.length === 1 && /^<th\b/i.test(cells[0][0]) && /\bcolspan=/i.test(cells[0][0])) {
      return insertedNumber ? row.replace(/(\bcolspan=["']?)(\d+)/i, (_, attr, span) => attr + (Number(span) + 1)) : row
    }
    if (!header && insertedNumber) {
      columns = Math.max(columns, cells.length)
      return opening + `<td data-row-no>${++rowNo}</td>` + contents + '</tr>'
    }
    if (insertedNumber || (header && offset !== firstHeader.index) || !cells[numberIndex]) return row
    const cell = cells[numberIndex][0]
    const marked = markNumberCell(header ? cell.replace(/>[^]*<\/th>$/i, '>No</th>') : cell)
    return opening + contents.slice(0, cells[numberIndex].index) + marked + contents.slice(cells[numberIndex].index + cell.length) + '</tr>'
  })
  const marked = numbered.replace(/^<table\b/i, '$& data-design-table')
  if (firstHeader) return marked
  const columnLabels = '<th scope="col">項目</th>'.repeat(columns)
  const headings = `<thead><tr><th scope="col" data-row-no>No</th>${columnLabels}</tr></thead>`
  return marked.replace(/(<tbody\b|<tr\b)/i, headings + '$&')
}

export function numberDesignTables(html) {
  return html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, table => {
    if (/^<table\b[^>]*\bdata-design-table\b/i.test(table)) return table
    const numbered = numberTable(table)
    return numbered === table ? table : `<div class="design-table-scroll">${numbered}</div>`
  })
}

export function designTables(md) {
  const render = md.renderer.render.bind(md.renderer)
  md.renderer.render = (tokens, options, env) => {
    const html = render(tokens, options, env)
    return /^[^/\\]+\.md$/.test(env?.relativePath ?? '') ? numberDesignTables(html) : html
  }
}
