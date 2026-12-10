const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5221';
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const fixture = `
const camps = [{camp_id:'alpha', camp_name:'测试甲营'}, {camp_id:'beta', camp_name:'测试乙营'}];
const archiveCamps = [{id:'alpha',name:'测试甲营',kinds:['tasks','events','writing']},{id:'beta',name:'测试乙营',kinds:['tasks','events']}];
const growthCamps = [{id:'m1',name:'甲一期',topic:'mother_self_compassion'}, {id:'p1',name:'乙一期',topic:'parent_action'}, {id:'m2',name:'甲二期',topic:'mother_self_compassion'}];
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
  if(name==='analyticsArchives' && data.action==='growth_options') return {camps:window.allowedGrowthCamps ?? growthCamps};
  if(name==='analyticsArchives' && data.action==='growth_learners') return {
    items:[{id:data.camp_id+'-learner',name:'测试昵称'}],has_more:data.offset===0
  };
  if(name==='analyticsArchives' && data.action==='growth_list') {
    if(data.enrollment_id!==data.camp_id+'-learner') throw Error('Unexpected learner scope');
    if(window.holdGrowthList) await new Promise(resolve=>{window.releaseGrowthList=resolve;});
    return {items:[{id:'sample',type:'writing',title:'测试书写',day:1,tags:[],revision:0,
      body:'模拟原文 '+data.camp_id+':'+data.offset}],dictionary:[],has_more:data.offset===0};
  }
  if(name==='analyticsArchives') return {
    tables:data.kinds.map(key=>({key,name:sources.find(source=>source.id===key).label,fields:['数据'],rows:[[key]]})),
    row_count:data.kinds.length,source_status:[],read_at_ms:Date.now()
  };
  if(name==='analyticsExportJobs' && data.action==='describe') return {groups:data.request.kinds.map(table=>({table,fields:[{id:table+':0',label:table}]}))};
  if(name==='analyticsExportJobs' && data.action==='submit') return {};
  throw Error('Unexpected fixture call: '+name);
}
`;

async function testGrowthFilters(page) {
  const openGrowth = () => page.getByRole('button', { name: '成长记录', exact: true }).click();
  const product = page.getByRole('combobox', { name: '训练产品', exact: true });
  const camp = page.getByRole('combobox', { name: '营期', exact: true });
  const learner = page.getByRole('combobox', { name: '学员', exact: true });
  const search = page.getByRole('textbox', { name: '学员昵称或 ID' });
  const values = select => select.locator('option').evaluateAll(options => options.map(o => o.value));
  const next = label => page.locator(`[aria-label="${label}"]`).getByRole('button', { name: '下一页' });
  await openGrowth();
  await product.waitFor();
  assert.equal(await product.inputValue(), '');
  assert.deepEqual(await product.locator('option').allTextContents(), ['全部训练产品', '妈妈自我关怀', '父母清醒行动力']);
  assert.deepEqual(await values(camp), ['m1', 'p1', 'm2']);
  await camp.selectOption('m2');
  await search.fill('测试昵称');
  await search.press('Enter');
  await next('学员分页').click();
  await learner.selectOption('m2-learner');
  await next('记录分页').click();
  await page.getByText('测试书写', { exact: true }).click();
  await page.getByText('模拟原文 m2:15').waitFor();

  await product.selectOption('mother_self_compassion');
  assert.deepEqual(await values(camp), ['m1', 'm2']);
  assert.equal(await camp.inputValue(), 'm2');
  assert.equal(await search.inputValue(), '');
  assert.equal(await learner.inputValue(), '');
  assert.equal(await page.locator('.growth-review').count(), 0);
  assert.equal(await page.locator('[aria-label="记录分页"]').count(), 0);
  await learner.selectOption('m2-learner');
  assert.deepEqual(await page.evaluate(() => {
    const {keyword,offset} = window.fixtureCalls.findLast(call => call.data.action==='growth_learners').data;
    return [keyword,offset];
  }), ['',0]);
  await page.getByText('模拟原文 m2:0').waitFor({ state: 'attached' });

  await page.evaluate(() => { window.holdGrowthList = true; });
  await next('记录分页').click();
  await page.waitForFunction(() => Boolean(window.releaseGrowthList));
  await product.selectOption('parent_action');
  assert.deepEqual(await values(camp), ['p1']);
  assert.equal(await camp.inputValue(), 'p1');
  assert.equal(await learner.inputValue(), '');
  await page.evaluate(() => { window.holdGrowthList = false; window.releaseGrowthList(); });
  await learner.locator('option[value="p1-learner"]').waitFor({ state: 'attached' });
  assert.equal(await page.locator('.growth-review').count(), 0);
  assert.equal(await page.evaluate(() => window.fixtureCalls.some(call => call.data.action==='growth_list' && call.data.camp_id==='p1')), false);
  await learner.selectOption('p1-learner');
  await page.getByText('模拟原文 p1:0').waitFor({ state: 'attached' });
  assert.equal(await page.getByText(/模拟原文 m2/).count(), 0);

  await page.getByRole('button', { name: '学员完成情况', exact: true }).click();
  await page.evaluate(() => { window.allowedGrowthCamps = [{id:'p1',name:'乙一期',topic:'parent_action'}]; });
  await openGrowth();
  await product.waitFor();
  assert.deepEqual(await values(product), ['', 'parent_action']);
  assert.deepEqual(await values(camp), ['p1']);
}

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
    await testGrowthFilters(page);
    assert.deepEqual(errors, []);
    console.log('PASS: authorized growth products, camp selection, search and pagination resets, and late private records.');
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
