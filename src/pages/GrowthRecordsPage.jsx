import React from 'react';
import { ChevronLeft, ChevronRight, Save, Search } from 'lucide-react';
import { archiveOperation } from '../lib/analyticsApi.js';
import './growthRecords.css';

const productNames = {
  mother_self_compassion: '妈妈自我关怀',
  parent_action: '父母清醒行动力',
};

function useGrowthRequest(action, camp, learner = '', keyword = '', offset = 0, refresh = 0) {
  const [state, set] = React.useState({ busy: false });
  const key = JSON.stringify([action, camp, learner, keyword, offset, refresh]);
  const allowed = action === 'growth_options' || (camp && (action === 'growth_learners' || learner));
  React.useEffect(() => {
    if (!allowed) return undefined;
    let alive = true;
    archiveOperation({ action, camp_id: camp, enrollment_id: learner, keyword, offset })
      .then((data) => { if (alive) set({ key, data }); })
      .catch((e) => { if (alive) set({ key, error: e.message }); });
    return () => { alive = false; };
  }, [allowed, key, action, camp, learner, keyword, offset]);
  return allowed && key !== state.key ? { busy: true } : allowed ? state : {};
}

function Pager({ offset, size, more, onChange, label }) {
  if (!offset && !more) return null;
  return <div className="growth-pager" aria-label={label}>
    <button className="ghost-button" type="button" aria-label="上一页" disabled={!offset} onClick={() => onChange(offset - size)}><ChevronLeft size={16} /></button>
    <span>第 {offset / size + 1} 页</span>
    <button className="ghost-button" type="button" aria-label="下一页" disabled={!more} onClick={() => onChange(offset + size)}><ChevronRight size={16} /></button>
  </div>;
}

function GrowthRecord({ row, dictionary, camp, learner, refresh }) {
  const [tags, setTags] = React.useState(row.tags.map((tag) => tag.id));
  const [saved, setSaved] = React.useState(row.tags);
  const [revision, setRevision] = React.useState(row.revision);
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState('');
  const [error, setError] = React.useState('');
  const dirty = saved.length !== tags.length || !saved.every((tag) => tags.includes(tag.id));
  async function save() {
    if (!dirty || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await archiveOperation({ action: 'growth_set', camp_id: camp, enrollment_id: learner,
        submission_id: row.id, tag_ids: tags, revision });
      setSaved(result.tags);
      setRevision(result.revision);
      setStatus('标签已保存');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const datetime = row.timestamp ? new Date(row.timestamp).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '';
  return <details className="growth-review">
    <summary>
      <strong>{row.title}</strong>
      <span>Day {row.day} · {row.type === 'writing' ? '书写' : '正念感悟'} {datetime}</span>
      <span>{saved.map((tag) => tag.name).join(' · ') || '未打标'}</span>
    </summary>
    <div className="growth-review-body">
      <section><h3>原始记录</h3><p className="growth-source">{row.body}</p></section>
      <fieldset disabled={busy}>
        <legend>成长标签</legend>
        {dictionary.map((tag) => <label className="growth-option" key={tag.id}>
          <input type="checkbox" checked={tags.includes(tag.id)} onChange={(e) => {
            setStatus('');
            setTags(e.target.checked ? tags.concat(tag.id) : tags.filter((id) => id !== tag.id));
          }} />
          <span><strong>{tag.name}</strong> <small>{tag.category}</small>
            <span>{tag.definition}</span><small>纳入：{tag.include}</small><small>不纳入：{tag.exclude}</small>
          </span>
        </label>)}
        <button type="button" className="primary-button" disabled={!dirty || busy} onClick={save}><Save size={16} />{busy ? '保存中…' : '保存标签'}</button>
        {error ? <p role="alert">{error} <button type="button" className="ghost-button" onClick={refresh}>刷新记录</button></p> : null}
        {status ? <p role="status">{status}</p> : null}
      </fieldset>
    </div>
  </details>;
}

function GrowthRecordList({ camp, learner, refresh, onRefresh }) {
  const [offset, setOffset] = React.useState(0);
  const marks = useGrowthRequest('growth_list', camp, learner, '', offset, refresh);
  return <>
    {marks.busy ? <p>正在加载成长记录…</p> : null}
    {marks.error ? <p role="alert">{marks.error}</p> : null}
    {marks.data && !marks.data.items.length ? <p>当前学员没有可查看的成长记录</p> : null}
    {marks.data?.items.map((row) => <GrowthRecord key={row.id + ':' + refresh} row={row} camp={camp}
      learner={learner} dictionary={marks.data.dictionary} refresh={onRefresh} />)}
    <Pager offset={offset} size={15} more={marks.data?.has_more} onChange={setOffset} label="记录分页" />
  </>;
}

export function GrowthRecordsPage() {
  const [product, setProduct] = React.useState('');
  const [camp, setCamp] = React.useState('');
  const [learner, setLearner] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [keyword, setKeyword] = React.useState('');
  const [learnerOffset, setLearnerOffset] = React.useState(0);
  const [refresh, setRefresh] = React.useState(0);
  const options = useGrowthRequest('growth_options', '', '', '', 0, refresh);
  const camps = options.data?.camps || [];
  const products = [...new Set(camps.map((entry) => entry.topic).filter(Boolean))];
  const activeProduct = products.includes(product) ? product : '';
  const visibleCamps = activeProduct ? camps.filter((entry) => entry.topic === activeProduct) : camps;
  const selected = visibleCamps.find((entry) => entry.id === camp)?.id || visibleCamps[0]?.id || '';
  const learners = useGrowthRequest('growth_learners', selected, '', keyword, learnerOffset, refresh);
  const people = learners.data?.items || [];
  function changeCamp(value) {
    setCamp(value);
    setQuery('');
    setKeyword('');
    setLearnerOffset(0);
    setLearner('');
  }
  return <>
    <header className="page-header"><h1>成长记录</h1></header>
    {options.error ? <div className="top-error" role="alert">{options.error}</div> : null}
    {options.busy ? <p>正在加载营期…</p> : !options.error && !camps.length ? <p>没有可打标的营期</p> : null}
    {selected ? <section className="panel growth-query">
      <label>训练产品 <select className="filter-select" value={activeProduct} onChange={(e) => {
        setProduct(e.target.value);
        changeCamp(selected);
      }}><option value="">全部训练产品</option>
        {products.map((topic) => <option key={topic} value={topic}>{productNames[topic] || topic}</option>)}
      </select></label>
      <label>营期 <select className="filter-select" value={selected} onChange={(e) => changeCamp(e.target.value)}>
        {visibleCamps.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.id}</option>)}
      </select></label>
      <form onSubmit={(e) => { e.preventDefault(); setKeyword(query.trim()); setLearnerOffset(0); setLearner(''); }}>
        <input className="filter-input" aria-label="学员昵称或 ID" placeholder="学员昵称或 ID" maxLength={64} value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="submit" className="ghost-button"><Search size={16} />查找学员</button>
      </form>
      {learners.error ? <p role="alert">{learners.error}</p> : null}
      <label>学员 <select className="filter-select" value={learner} disabled={learners.busy || !people.length}
        onChange={(e) => setLearner(e.target.value)}>
        <option value="">{learners.busy ? '加载中…' : people.length ? '选择学员' : '没有匹配学员'}</option>
        {people.map((person) => <option key={person.id} value={person.id}>{person.name}{person.user_id ? ' · ' + person.user_id : ''}</option>)}
      </select></label>
      <Pager offset={learnerOffset} size={30} more={learners.data?.has_more} onChange={(value) => {
        setLearnerOffset(value); setLearner('');
      }} label="学员分页" />
    </section> : null}
    {selected && learner ? <GrowthRecordList key={JSON.stringify([selected, learner])} camp={selected}
      learner={learner} refresh={refresh} onRefresh={() => setRefresh(refresh + 1)} /> : null}
  </>;
}
