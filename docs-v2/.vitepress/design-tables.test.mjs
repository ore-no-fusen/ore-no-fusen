import assert from 'node:assert/strict'
import test from 'node:test'
import { designTables, numberDesignTables } from './design-tables.mjs'

test('adds a No column and retains existing numbering', () => {
  const missing = '<table><thead><tr><th>対象</th><th>条件</th></tr></thead><tbody><tr><td>添付</td><td>保持</td></tr></tbody></table>'
  assert.match(numberDesignTables(missing), /<th scope="col" data-row-no>No<\/th><th>対象/)
  assert.match(numberDesignTables(missing), /<td data-row-no>1<\/td><td>添付/)
  const existing = '<table><tr><th>No.</th><th>機能</th></tr><tr><td>7</td><td>送信</td></tr></table>'
  assert.match(numberDesignTables(existing), /<th data-row-no>No<\/th><th>機能/)
  assert.match(numberDesignTables(existing), /<td data-row-no>7<\/td><td>送信/)
})

test('preserves multi-row headers and skips category rows when numbering', () => {
  const table = '<table><thead><tr><th colspan="2">要求</th></tr><tr><th>ID</th><th>条件</th></tr></thead><tbody><tr><th colspan="2">基本</th></tr><tr><td rowspan="2">A</td><td>一つ目</td></tr><tr><td>二つ目</td></tr></tbody></table>'
  const result = numberDesignTables(table)
  assert.match(result, /<th scope="col" data-row-no rowspan="2">No<\/th>/)
  assert.match(result, /<th colspan="3">基本<\/th>/)
  assert.match(result, /<td data-row-no>1<\/td><td rowspan="2">A/)
  assert.match(result, /<td data-row-no>2<\/td><td>二つ目/)
})

test('does not change user-guide tables', () => {
  const table = '<table><tr><th>操作</th></tr><tr><td>保存</td></tr></table>'
  const md = { renderer: { render: () => table } }
  designTables(md)
  assert.equal(md.renderer.render([], {}, { relativePath: 'user-guide/basic.md' }), table)
  assert.match(md.renderer.render([], {}, { relativePath: '004_TEST.md' }), /data-row-no>No/)
})
