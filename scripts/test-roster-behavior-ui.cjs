const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5221';
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const fixture = `
const camps = [{camp_id:'alpha', camp_name:'测试甲营'}, {camp_id:'beta', camp_name:'测试乙营'}];
const archiveCamps = [{id:'alpha',name:'测试甲营',kinds:['tasks','events','writing']},{id:'beta',name:'测试乙营',kinds:['tasks','events']}];
const sources = [{id:'tasks',label:'任务记录'}, {id:'events',label:'学习行为'}, {id:'writing',label:'书写正文'}];
const days = [{day_number:0,title:''},{day_number:1,title:'测试课程'}];
const tasks = [{task_id:'a',task_type:'reading',title:'阅读甲'},{task_id:'b',task_type:'reading',title:'阅读乙'},{task_id:'c',task_type:'writing',title:''}];
export const getCurrentSession = async () => ({ user:{ id:'synthetic-admin' } });
export const signOut = async () => {};
export const signInWithPassword = getCurrentSession;
export async function callFunction(name, data) {
  (window.fixtureCalls ||= []).push({name, data:structuredClone(data)});
  if(name==='analyticsCamps') return {items:camps};
  if(name==='analyticsCohortSummary') return {};
  if(name==='analyticsCohortUsers') return {
    items:[{enrollment_id:'test-learner',nickname:'测试学员',verified_completed_days:3,day0_done:true,day_task_times:{a:Date.UTC(2026,10,30,16,40),c:null}}],
    course_days:days,day_tasks:data.day_number===1?tasks:[],total:1,
  };
  if(name==='analyticsArchives' && data.action==='options') return { camps:archiveCamps,sources };
  if(name==='analyticsArchives') return {
    tables:data.kinds.map(key=>({key,name:sources.find(source=>source.id===key).label,fields:['数据'],rows:[[key]]})),
    row_count:data.kinds.length,source_status:[],read_at_ms:Date.now()
  };
  if(name==='analyticsExportJobs' && data.action==='describe') return {groups:data.request.kinds.map(table=>({table,fields:[{id:table+':0',label:table}]}))};
  if(name==='analyticsExportJobs' && data.action==='submit') return {};
  throw Error('Unexpected fixture call: '+name);
}
`;

async function test() {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 820 }, timezoneId: 'America/Los_Angeles' });
    const page = await context.newPage();
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) { errors.push('Unexpected network request'); return route.abort(); }
      if (url.pathname === '/src/lib/cloudbaseClient.js') return route.fulfill({ contentType: 'application/javascript', body: fixture });
      return route.continue();
    });
    await page.goto(base);
    await page.getByRole('button', { name: '行为导出', exact: true }).click();
    await page.getByLabel('测试甲营', { exact: true }).check();
    const downloadButton = page.getByRole('button', { name: '导出行为记录' });
    assert.equal(await downloadButton.isDisabled(), true);
    await page.getByLabel('任务记录', { exact: true }).check();
    await page.getByLabel('学习行为', { exact: true }).check();
    await page.getByLabel('书写正文', { exact: true }).check();
    assert.equal(await downloadButton.isDisabled(), true);
    await page.getByLabel('书写正文', { exact: true }).uncheck();
    const downloaded = page.waitForEvent('download');
    await downloadButton.click();
    const file = await downloaded;
    const workbook = execFileSync('unzip', ['-p', await file.path(), 'xl/workbook.xml'], { encoding: 'utf8' });
    assert.match(workbook, /任务记录/);
    assert.match(workbook, /学习行为/);
    assert.doesNotMatch(workbook, /书写正文/);
    await page.getByRole('button', { name: '加入导出队列' }).click();
    await page.getByRole('button', { name: '确认排队' }).click();
    await page.getByText('已加入导出中心', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.fixtureCalls.find(call => call.data.action === 'submit').data.request.kinds), ['tasks', 'events']);
    await page.getByLabel('测试乙营', { exact: true }).check();
    assert.equal(await page.getByLabel('书写正文', { exact: true }).count(), 0);
    assert.equal(await downloadButton.isDisabled(), true);

    await page.getByRole('button', { name: '学员完成情况', exact: true }).click();
    const day = page.getByLabel('学习日', { exact: true });
    await day.selectOption('1');
    const row = page.getByRole('row').filter({ hasText: '测试学员' });
    await row.getByText('2026-12-01 00:40', { exact: true }).waitFor();
    await row.getByText('未完成', { exact: true }).waitFor();
    await row.getByText('已完成（无时间）', { exact: true }).waitFor();
    assert.equal(await page.getByRole('columnheader').filter({ hasText: /阅读[甲乙]/ }).count(), 2);
    await page.setViewportSize({ width: 390, height: 820 });
    const region = page.getByRole('region', { name: '学员列表' });
    assert.ok(await region.evaluate(node => node.scrollWidth > node.clientWidth));
    await day.selectOption('0');
    await page.getByText('所选学习日暂无任务').waitFor();
    assert.equal(await page.getByRole('columnheader').filter({ hasText: /阅读[甲乙]/ }).count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: multiselect Excel and queue, permissions, and roster learning-day timestamps with local fixtures.');
  } finally {
    await browser.close();
  }
}

async function preview() {
  const { createServer } = await import('vite');
  const server = await createServer({
    plugins: [{
      name: 'local-analytics-fixture',
      enforce: 'pre',
      load(id) { if (id.endsWith('/src/lib/cloudbaseClient.js')) return fixture; },
    }],
    server: { host: '127.0.0.1', port: Number(new URL(base).port), strictPort: true },
  });
  await server.listen();
  server.printUrls();
}

(process.argv.includes('--preview') ? preview() : test())
  .catch(error => { console.error(error); process.exitCode = 1; });
