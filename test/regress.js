// 回归测试：用已经确认的 1890 年剧情情形，固定“正确结果”。改任何东西都先跑这里。
import assert from 'assert';
import * as E from '../src/engine.js';
import * as B from '../src/bundle.js';
import { addDays, cmp } from '../src/date.js';
import { defaultState, DEFAULT_SETTINGS } from '../src/store.js';
import { buildInjection } from '../src/inject.js';
import { historyOf, normalizeOpinion, quoteInText } from '../src/analysis.js';
import { takeSnapshot, rollbackFrom } from '../src/rollback.js';

const S = { ...DEFAULT_SETTINGS };
const ok = name => console.log('  ✓ ' + name);
console.log('回归测试（1890）');

function base(seed = 'reg') {
    const t = defaultState(); t.seed = seed;
    t.pennames = [{ id: 'ee', name: 'E.E.', owner: '勒鲁', knownBy: ['mir'] }];
    t.outlets = [
        { id: 'echo', name: '巴黎回声报', periodicity: 'daily', circle: 'general', tier: 3, sections: ['review', 'notice', 'echo', 'reader_letters'] },
        { id: 'figaro', name: '费加罗报', periodicity: 'daily', circle: 'general', tier: 5 },
        { id: 'merc', name: '法兰西信使', periodicity: 'monthly', circle: 'literary', tier: 3, monthDays: [1] },
    ];
    t.persons = [
        { id: 'mir', name: '米尔博', roles: ['writer', 'journalist'], outletIds: ['echo'], reads: [], interests: ['社会', '死刑'], likes: ['同情'], dislikes: [], closeness: 3, active: true, real: true, monthlyCapacity: 2 },
        { id: 'gour', name: '古尔蒙', roles: ['critic'], outletIds: ['merc'], reads: ['merc'], interests: ['宗教', '象征'], likes: [], dislikes: [], closeness: 1, active: true, real: true, monthlyCapacity: 2 },
        { id: 'vin', name: '文森特', roles: [], outletIds: [], reads: ['echo'], interests: ['社会', '同情'], likes: ['同情'], dislikes: [], closeness: 2, active: true, real: true },
        { id: 'theo', name: '提奥', roles: [], outletIds: [], reads: [], interests: ['绘画'], likes: [], dislikes: [], closeness: 1, active: true, real: true },
    ];
    t.works = [
        { id: 'aine', title: '长子', pennameId: 'ee', form: 'serial', outletId: 'echo', pubDate: '1890-04-15', endDate: '1890-04-19', themes: ['家庭', '同情', '社会'] },
        { id: 'ld1', title: '生者与死亡 第一册', pennameId: 'ee', form: 'pamphlet', outletId: 'merc', pubDate: '1890-05-01', themes: ['宗教', '死亡'] },
        { id: 'ishb', title: '石田日记 单行本', pennameId: 'ee', form: 'translation_book', outletId: 'echo', pubDate: '1890-06-23', datePrecision: 'noLaterThan', themes: ['日本', '日记'] },
    ];
    t.currentDate = '1890-04-10';
    return t;
}

// 1. 文森特 4 月在圣雷米读作品，不会用到 5 月 20 日才开始的同住关系
{
    let early = 0, late = 0, earlyRead = 0;
    for (let i = 0; i < 40; i++) {
        const t = base('vin' + i);
        t.persons.find(p => p.id === 'vin').relations = [{ to: 'theo', type: 'family', closeness: 3, frequency: 'daily', discloseOpinions: true, since: '1890-05-20' }];
        E.advanceTo(t, '1890-09-01', S, null);
        const rv = t.receptions.find(r => r.personId === 'vin' && r.workId === 'aine' && E.READ_DONE.includes(r.read));
        const told = t.recommends?.aine?.theo;
        if (rv && told && told.by === 'vin') { assert(cmp(told.date, '1890-05-20') >= 0, `谈起日期 ${told.date} 不能早于关系开始`); if (cmp(rv.readDate, '1890-04-20') < 0) early++; else late++; }
        if (rv && cmp(rv.readDate, '1890-04-19') <= 0) earlyRead++;
        if (rv && cmp(rv.readDate, '1890-04-19') <= 0 && told?.by === 'vin') assert.fail('四月中读完，五月二十日才同住，相隔一个多月，不应谈起');
    }
    assert(earlyRead > 0, '样本里要有四月中就读完的');
    ok(`四月中就读完的 ${earlyRead} 次都没有谈起（同住一个多月后才开始）；其余 ${late} 次谈起都不早于 5-20`);
}

// 2. 关系在交谈之前就断了：不谈
{
    for (let i = 0; i < 30; i++) {
        const t = base('until' + i);
        t.persons.find(p => p.id === 'vin').relations = [{ to: 'theo', type: 'family', closeness: 3, frequency: 'monthly', until: '1890-04-17' }];
        E.advanceTo(t, '1890-09-01', S, null);
        const told = t.recommends?.aine?.theo;
        if (told?.by === 'vin') assert(cmp(told.date, '1890-04-17') <= 0, '断了往来之后不会再谈起');
    }
    ok('关系结束之后不会再谈起');
}

// 3. 古尔蒙 5 月评价第一册，不参考他 8 月才形成的看法
{
    const t = base();
    t.receptions = [
        { id: 'r5', personId: 'gour', workId: 'ld1', read: 'finished', readDate: '1890-05-06', opinion: null },
        { id: 'r8', personId: 'gour', workId: 'aine', read: 'finished', readDate: '1890-08-20', opinion: { summary: '八月的看法：作者越写越好' } },
        { id: 'r4', personId: 'gour', workId: 'aine', read: 'finished', readDate: '1890-04-20', opinion: { summary: '四月的看法' } },
    ];
    const h = historyOf(t, 'gour', 'r5', 'ee', '1890-05-06');
    assert.equal(h.length, 1); assert(h[0].includes('四月的看法') && !h.join().includes('八月'));
    ok('生成看法时只给此前已形成的旧看法');
}

// 4. 第三方之间的私信，主角不会立刻知道
{
    const t = base(); t.currentDate = '1890-08-30';
    B.applyBundle(t, B.normalizeBundle({ reactions: [
        { date: '1890-08-26', layer: 'private_letter', person: '米尔博', work: '长子', to: '主角', polarity: 1, summary: '寄给主角的信' },
        { date: '1890-08-27', layer: 'private_letter', person: '米尔博', work: '长子', to: '瓦莱特', polarity: -1, summary: '米尔博写给瓦莱特的信' },
        { date: '1890-08-28', layer: 'private_letter', person: '古尔蒙', work: '长子', to: '瓦莱特', knownAt: '1890-09-05', summary: '古尔蒙写给瓦莱特，九月才传到主角耳朵里' },
    ] }), { settings: S });
    const [toMe, third, later] = t.ledger.slice(-3);
    assert(E.knownToUser(t, toMe)); assert(!E.knownToUser(t, third)); assert(!E.knownToUser(t, later));
    const inj = buildInjection(t, null, S);
    assert(inj.includes('寄给主角的信') && !inj.includes('写给瓦莱特'));
    t.currentDate = '1890-09-06';
    assert(E.knownToUser(t, later), '标了得知日期的，到那天之后才知道');
    ok('第三方私信不注入主对话；标了得知日期的，到期后才算主角知道');
}

// 5. 《石田日记》单行本只知道“不晚于 6 月 23 日”：不把它当真实首发日
{
    const t = base(); const w = t.works.find(x => x.id === 'ishb');
    const eff = E.effectivePubDate(t, w);
    assert(cmp(eff, '1890-06-23') <= 0 && cmp(eff, addDays('1890-06-23', -21)) >= 0, `推算日 ${eff}`);
    E.advanceTo(t, '1890-07-31', S, null);
    const rs = t.receptions.filter(r => r.workId === 'ishb' && r.contactDate);
    assert(rs.every(r => cmp(r.contactDate, eff) >= 0));
    assert(rs.every(r => r.why.some(x => x.includes('首发日期不确定'))));
    ok(`“不晚于 6-23”按 ${eff} 推算，并在“为什么”里写明`);
}

// 6. 只读了开头的人，不能引用后面才有的情节
{
    const src = '开头一段：长子回到家里，父亲沉默不语。'.repeat(150) + '结尾一段：他最终在桥上做了决定。'.repeat(30);
    const head = src.slice(0, 2500);
    const op = normalizeOpinion({ summary: 'x', dimensions: { technique: { score: 1, evidence: [{ quote: '他最终在桥上做了决定' }] }, emotion: { score: 1, evidence: [{ quote: '父亲沉默不语' }] } },
        styleNotes: [{ aspect: '节奏', verdict: '有力', quote: '他最终在桥上做了决定' }] }, null, head);
    assert.equal(op.dimensions.technique, null, '引用读不到的结尾，判为尚未判断');
    assert.equal(op.dimensions.emotion, 1);
    assert.equal(op.styleNotes.length, 0);
    assert(quoteInText('长子回到家里……父亲沉默不语', src)); assert(!quoteInText('长子在战场上阵亡', src));
    ok('引文逐条对原文核验；只读了开头的人，引用结尾的情节会被驳回');
}

// 7. 同一天 14 封、之后累计 82 封：总数是 82，不是 96
{
    const t = base(); t.currentDate = '1890-04-30';
    const old = B.normalizeBundle({ works: [{ title: '长子', pubDate: '1890-04-15' }], reactions: [{ date: '1890-04-17', layer: 'reader_letters', work: '长子', outlet: '巴黎回声报', count: 14 }] });
    const neu = B.normalizeBundle({ works: [{ title: '长子', pubDate: '1890-04-15' }], reactions: [{ date: '1890-04-22', layer: 'reader_letters', work: '长子', outlet: '巴黎回声报', count: 82, summary: '累计' }] });
    B.applyBundle(t, old, { settings: S }); B.applyBundle(t, neu, { settings: S, sync: true });
    const total = t.ledger.filter(e => e.layer === 'reader_letters' && e.status === 'approved').reduce((n, e) => n + (e.count || 0), 0);
    assert.equal(total, 82);
    ok('以新版为准导入时，读者来信累计数不重复相加');
}

// 8. 改写一条历史消息：撤销相应推演，不影响独立确认的事实
{
    const t = base(); t.currentDate = '1890-04-14';
    B.applyBundle(t, B.normalizeBundle({ reactions: [{ date: '1890-04-12', layer: 'notice', person: '古尔蒙', outlet: '法兰西信使', polarity: 1, summary: '已确认的短评' }] }), { settings: S });
    takeSnapshot(t, 10, '1890-05-20');
    E.advanceTo(t, '1890-05-20', S, null);
    assert(t.receptions.length > 0);
    rollbackFrom(t, 10);
    assert.equal(t.currentDate, '1890-04-14'); assert.equal(t.receptions.filter(r => r.origin !== 'manual').length, 0);
    assert(t.ledger.some(e => e.text?.summary === '已确认的短评' && e.status === 'approved'));
    ok('回滚撤掉推演，手动和导入的已确认事实保留');
}

// 9. 时间旅行测试：按日推演 = 每 14 天推演 = 分段回溯；任何时刻都没人提前知道未来
{
    const sig = t => t.receptions.filter(r => r.read && r.read !== 'none').map(r => [r.personId, r.workId, r.channel, r.read, r.readDate, r.polarity].join('|')).sort().join('\n');
    const run = step => {
        const t = base('tt'); t.currentDate = '1890-04-01';
        let d = '1890-04-01';
        while (cmp(d, '1890-09-01') < 0) {
            d = addDays(d, step); if (cmp(d, '1890-09-01') > 0) d = '1890-09-01';
            E.advanceTo(t, d, { ...S, autoApprove: 'none' }, null);
            // 没有人提前知道未来：已入账/候选的都不晚于今天，主角已知的都不晚于今天
            for (const e of t.ledger) if (e.status !== 'scheduled') assert(cmp(e.date, d) <= 0, `${e.date} 的事件在 ${d} 就出现了`);
            for (const e of t.ledger) if (E.knownToUser(t, e)) assert(cmp(e.date, d) <= 0);
        }
        return t;
    };
    const daily = run(1), fort = run(14);
    assert.equal(sig(daily), sig(fort), '按日推演与每 14 天推演结果应一致');
    const bf = base('tt'); bf.currentDate = '1890-09-01';
    const b = E.backfillBegin(bf, { ...S, autoApprove: 'none' }, null, { mode: 'all' });
    for (const d of ['1890-05-01', '1890-06-15', '1890-08-01', b.to]) E.backfillStep(bf, { ...S, autoApprove: 'none' }, null, d);
    E.backfillEnd(bf);
    const n = sig(daily).split('\n').length;
    const same = sig(bf).split('\n').filter(x => sig(daily).includes(x)).length;
    assert(same / n >= 0.9, `分段回溯与逐日推演的阅读记录应基本一致（${same}/${n}）`);
    ok(`逐日、每 14 天推演结果完全一致；分段回溯一致 ${same}/${n}；任何时刻都没有未来的事件提前出现`);
}

// 10. 不定期刊物：没有已知刊期的，评论要你确认、不自动入账；有已知刊期的只落在那几天
{
    const t = base('irr');
    t.outlets.push({ id: 'irr', name: '某不定期刊', periodicity: 'irregular', circle: 'literary', tier: 2 });
    t.persons.find(p => p.id === 'gour').outletIds = ['irr'];
    let flagged = 0, auto = 0;
    for (let i = 0; i < 30; i++) {
        const u = JSON.parse(JSON.stringify(t)); u.seed = 'irr' + i;
        E.advanceTo(u, '1890-09-01', S, null);
        for (const e of u.ledger.filter(e => e.outletId === 'irr')) { if (e.flags?.some(f => f.startsWith('不定期刊物'))) flagged++; if (e.auto) auto++; }
    }
    assert(auto === 0, '不定期刊物上的评论不自动入账');
    const slots = E.columnSlots({ periodicity: 'irregular', issueDates: ['1890-05-03', '1890-06-14'] }, '1890-05-01', '1890-06-30');
    assert.deepEqual(slots, ['1890-05-03', '1890-06-14']);
    ok(`不定期刊物：无刊期时 ${flagged} 条都标了“请核对”、无一自动入账；有刊期时只落在已知日期`);
}

// 11. 只有署名反响、没有阅读记录：记为“读过，程度不详”，不推断读完
{
    const t = base(); t.currentDate = '1890-05-10';
    B.applyBundle(t, B.normalizeBundle({ reactions: [{ date: '1890-05-05', layer: 'notice', person: '古尔蒙', outlet: '法兰西信使', work: '生者与死亡 第一册', polarity: 0 }] }), { settings: S });
    const r = t.receptions.find(x => x.personId === 'gour' && x.workId === 'ld1');
    assert.equal(r.read, 'unknown');
    ok('由署名反响补的阅读记录是“读过，程度不详”');
}

// 12. 没填常读刊物的人，不会被当成订阅了所有大报
{
    let reader = 0, browse = 0;
    for (let i = 0; i < 60; i++) {
        const t = base('br' + i);
        t.works.push({ id: 'fig', title: '费加罗上的文章', pennameId: 'ee', form: 'article', outletId: 'figaro', pubDate: '1890-05-10', themes: ['绘画'] });
        E.advanceTo(t, '1890-06-30', S, null);
        const r = t.receptions.find(x => x.personId === 'theo' && x.workId === 'fig');
        if (r?.channel === 'reader') reader++;
        if (r?.channel === 'browse') browse++;
    }
    assert.equal(reader, 0); assert(browse > 3 && browse < 40, `偶尔翻到 ${browse}/60`);
    ok(`没填常读刊物：不算“常读”，只按“偶尔翻到大报”接触（${browse}/60）`);
}
// 13. 主角的私人信息：只有登记的知情者、在知情日之后才知道；生成看法、写稿只给知情者
{
    const P = await import('../src/perception.js');
    const { buildWriterPrompt } = await import('../src/writer.js');
    const { generateOpinion } = await import('../src/analysis.js');
    const t = base('pf'); t.currentDate = '1890-09-01';
    t.pennames[0].knownBy = ['mir', 'gour'];
    t.privateFacts = [{ id: 'f1', topic: '语言与母语', text: '法语不是勒鲁的母语，他对自己的法语文章没有信心', knownBy: [{ personId: 'gour', since: '1890-05-10', via: 'told', believes: true }] }];
    assert.equal(P.factsKnownBy(t, 'mir', '1890-09-01').length, 0, '米尔博没登记，不知道');
    assert.equal(P.factsKnownBy(t, 'gour', '1890-05-01').length, 0, '知情日之前不知道');
    assert.equal(P.factsKnownBy(t, 'gour', '1890-06-01').length, 1);
    // 写稿：公开文章不得写出私事；不知情的人什么都不知道
    t.ledger.push({ id: 'pv1', origin: 'manual', date: '1890-08-20', layer: 'notice', personId: 'gour', outletId: 'merc', workId: 'ld1', pennameId: 'ee', polarity: 1, status: 'approved', flags: [] });
    t.ledger.push({ id: 'pv2', origin: 'manual', date: '1890-08-20', layer: 'notice', personId: 'mir', outletId: 'echo', workId: 'aine', pennameId: 'ee', polarity: 1, status: 'approved', flags: [] });
    const wg = buildWriterPrompt(t, t.ledger.find(e => e.id === 'pv1'), null, S).user;
    const wm = buildWriterPrompt(t, t.ledger.find(e => e.id === 'pv2'), null, S).user;
    assert(wg.includes('母语') && wg.includes('绝不能写出来')); assert(!wm.includes('母语不是') && wm.includes('不知道主角的任何私人情况'));
    // 生成看法：提示词里只有知情者的私事；“确知”的认知对不上他知道的事 → 降为推测
    let seen = '';
    globalThis.SillyTavern = { getContext: () => ({ generateRaw: async a => { seen = a.prompt; return JSON.stringify({ summary: '还行', dimensions: {}, beliefsAboutAuthor: [
        { topic: '身份与背景', belief: '作者是在中国长大的', kind: 'fact', confidence: 0.9 },
        { topic: '文风与语言', belief: '法语不是他的母语，所以句子很直接', kind: 'self_report', confidence: 0.7 },
        { topic: '公开回应与论战', belief: '他似乎不喜欢公开论战', kind: 'inference', confidence: 0.5 }] }); } }) };
    const rm = { id: 'rm', personId: 'mir', workId: 'aine', read: 'finished', readDate: '1890-08-01', polarity: 1, strength: 'mild' };
    const rg = { id: 'rg', personId: 'gour', workId: 'ld1', read: 'finished', readDate: '1890-08-01', polarity: 1, strength: 'mild' };
    t.receptions.push(rm, rg);
    await generateOpinion(t, rm, null, { apiMode: 'st' });
    assert(!seen.includes('母语不是') && seen.includes('不知道勒鲁的任何私人情况'), '不知情者的提示词里没有私事');
    const pm = t.perceptions.filter(p => p.recId === 'rm');
    assert(pm.every(p => p.kind === 'inference' || p.kind === 'rumor' || p.kind === 'misread'), '不知情者的认知不能是“确知/本人说的”');
    await generateOpinion(t, rg, null, { apiMode: 'st' });
    assert(seen.includes('法语不是勒鲁的母语'));
    const pg = t.perceptions.filter(p => p.recId === 'rg');
    assert.equal(pg.find(p => p.belief.includes('中国')).kind, 'inference', '编出来的“确知”降为推测');
    assert.equal(pg.find(p => p.belief.includes('母语')).kind, 'self_report', '对得上知情内容的保留');
    // 回滚撤掉阅读记录时，相应的认知一起撤
    t.receptions = t.receptions.filter(r => r.id !== 'rm');
    takeSnapshot(t, 99, '1890-09-02'); rollbackFrom(t, 99);
    assert(!t.perceptions.some(p => p.recId === 'rm'));
    delete globalThis.SillyTavern;
    ok('私人信息只给知情者（含知情日）；公开文章不写私事；“确知”的认知必须对得上他真知道的事');
}

// 14. 私事外传只出候选；“绝不外传”的不出
{
    let n = 0, strict = 0;
    for (let i = 0; i < 40; i++) {
        const t = base('fl' + i);
        t.persons.find(p => p.id === 'vin').relations = [{ to: 'theo', type: 'family', closeness: 3, frequency: 'daily', trust: 0.9, discloseIdentity: true }];
        t.privateFacts = [{ id: 'a', text: '甲事', knownBy: [{ personId: 'vin', since: '1890-01-01' }] }, { id: 'b', text: '乙事', secret: 'strict', knownBy: [{ personId: 'vin', since: '1890-01-01' }] }];
        E.advanceTo(t, '1890-09-01', S, null);
        n += (t.factLeaks || []).filter(l => l.factId === 'a').length; strict += (t.factLeaks || []).filter(l => l.factId === 'b').length;
        assert(!t.privateFacts[0].knownBy.some(k => k.personId === 'theo'), '候选不会自动生效');
    }
    assert(n > 0 && strict === 0);
    ok(`私事外传只出候选（${n} 次），不自动生效；“绝不外传”的不出`);
}
// 15. 认知对照：程序只标能确定的出入；“截至某天”只看那天之前的
{
    const I = await import('../src/image.js');
    const t = base('pc'); t.currentDate = '1890-09-01';
    t.privateFacts = [{ id: 'f1', topic: '语言与母语', text: '法语不是母语', knownBy: [{ personId: 'gour', since: '1890-05-10' }] }];
    t.perceptions = [
        { id: 'b1', observerId: 'mir', target: 'pen:ee', topic: '思想倾向', belief: '他同情穷人但不信革命', kind: 'inference', formedAt: '1890-05-01' },
        { id: 'b2', observerId: 'mir', target: 'pen:ee', topic: '身份与背景', belief: '作者是比利时人', kind: 'misread', formedAt: '1890-08-01' },
        { id: 'b3', observerId: 'gour', target: 'pen:ee', topic: '文风与语言', belief: '句子短而直', kind: 'inference', formedAt: '1890-06-01' },
    ];
    t.selfImage = [{ id: 's1', mode: 'self', topic: '思想倾向', text: '我不想说教', since: '' }];
    t.assumed = [
        { id: 'a1', personId: 'mir', topic: '思想倾向', belief: '米尔博觉得我太说教', since: '' },
        { id: 'a2', personId: 'gour', topic: '文风与语言', belief: '句子短而直，很干净', since: '' },
        { id: 'a3', personId: 'theo', topic: '能力与潜力', belief: '提奥觉得我有天分', since: '' },
    ];
    const m = I.perceptionMatrix(t, { penId: 'ee' });
    const row = k => m.rows.find(r => r.topic === k);
    assert(row('身份与背景').flags.some(f => f.type === 'misread'));
    assert(row('思想倾向').flags.some(f => f.type === 'assumed_diff'), '你以为的和实际字面对不上');
    assert(!row('文风与语言').flags.length, '对得上的不标');
    assert(row('能力与潜力').flags.some(f => f.type === 'assumed_none'), '对方没形成看法');
    assert(row('文风与语言').facts.length === 1, '母语的私事归到“文风与语言”');
    const early = I.perceptionMatrix(t, { penId: 'ee', asOf: '1890-07-01' });
    assert(!early.rows.find(r => r.topic === '身份与背景')?.persons.length, '7 月还没有 8 月的误解');
    ok('认知对照：误解、你以为的对不上、对方没形成看法都会标出；截至日期之前的才算');
}

// 16. 公众形象只看公开材料；没有依据的不收；材料少不能说“普遍”
{
    const I = await import('../src/image.js');
    const t = base('pi'); t.currentDate = '1890-09-01';
    t.privateFacts = [{ id: 'f1', topic: '语言与母语', text: '秘密：法语不是母语', knownBy: [{ personId: 'mir', since: '1890-05-01' }] }];
    t.ledger.push(
        { id: 'p1', origin: 'manual', date: '1890-05-02', layer: 'review', personId: 'gour', outletId: 'merc', workId: 'ld1', pennameId: 'ee', polarity: 1, status: 'approved', flags: [], text: { summary: '古尔蒙赞其宗教感' } },
        { id: 'p2', origin: 'manual', date: '1890-05-03', layer: 'private_letter', personId: 'mir', workId: 'aine', pennameId: 'ee', polarity: 1, status: 'approved', flags: [], text: { summary: '私信：米尔博说秘密内容' } },
        { id: 'p3', origin: 'manual', date: '1890-10-03', layer: 'review', personId: 'gour', outletId: 'merc', workId: 'ld1', pennameId: 'ee', polarity: -1, status: 'approved', flags: [], text: { summary: '未来的书评' } });
    t.selfImage = [{ id: 'c1', mode: 'claim', topic: '创作动机', text: '我写作是为了让人看见长子的处境', since: '1890-06-01' }, { id: 's1', mode: 'self', topic: '其他', text: '自认的心里话', since: '' }];
    const pr = I.buildImagePrompt(t, { penId: 'ee', circle: 'literary', asOf: '1890-09-01', era: null });
    assert(pr.user.includes('宗教感') && !pr.user.includes('私信') && !pr.user.includes('秘密') && !pr.user.includes('未来的书评') && !pr.user.includes('心里话'));
    assert(pr.user.includes('让人看见长子'), '作者的公开说法算公开材料');
    const n = I.normalizeImage({ items: [
        { topic: '思想倾向', belief: '有宗教感', spread: 'wide', basis: ['E1'] },
        { topic: '其他', belief: '没有依据的说法', spread: 'wide', basis: [] },
        { topic: '其他', belief: '编号不存在', basis: ['E9'] }] }, pr.refs);
    assert.equal(n.items.length, 1); assert.equal(n.items[0].spread, 'some', '一篇文章不能说“普遍”');
    // 生成后回滚撤掉
    takeSnapshot(t, 10, '1890-09-01');
    globalThis.SillyTavern = { getContext: () => ({ generateRaw: async () => JSON.stringify({ summary: 's', items: [{ topic: '思想倾向', belief: '有宗教感', basis: ['E1'] }] }) }) };
    const img = await I.generatePublicImage(t, { penId: 'ee', circle: 'literary', asOf: '1890-09-01', settings: { apiMode: 'st' } });
    assert(img.items.length === 1 && I.latestImage(t, 'ee', 'literary', '1890-09-01'));
    assert(!I.latestImage(t, 'ee', 'literary', '1890-08-01'), '更早的日期看不到之后整理的');
    const { penEntry } = await import('../src/lore.js');
    const pe = penEntry(t, t.pennames[0]);
    assert(pe.content.includes('有宗教感') && pe.content.includes('让人看见长子') && !pe.content.includes('心里话'), '世界书：公众形象与公开说法');
    rollbackFrom(t, 10);
    assert(!(t.publicImages || []).length, '回滚撤掉之后整理的公众形象');
    delete globalThis.SillyTavern;
    ok('公众形象只依据公开材料（不含私信、私事、未来的文章、主角心里话）；没有依据的不收；回滚一起撤');
}

// 17. 作者的公开说法：之后读到的人可以“本人说的”；之前不行；手记也一样核对
{
    const I = await import('../src/image.js');
    const P = await import('../src/perception.js');
    const t = base('cl'); t.currentDate = '1890-09-01';
    t.selfImage = [{ id: 'c1', mode: 'claim', topic: '创作动机', text: '我写作是为了让人看见长子的处境', since: '1890-06-01', pennameId: 'ee' }];
    const b = [{ topic: '创作动机', belief: '作者说他是为了让人看见长子的处境', kind: 'self_report' }];
    const after = P.storePerceptions(t, { rec: { id: 'r1', workId: 'aine' }, person: t.persons[0], target: 'pen:ee', beliefs: b, date: '1890-07-01' });
    const before = P.storePerceptions(t, { rec: { id: 'r2', workId: 'aine' }, person: t.persons[0], target: 'pen:ee', beliefs: b, date: '1890-05-01' });
    assert.equal(after[0].kind, 'self_report'); assert.equal(before[0].kind, 'inference');
    const f = P.storePerceptions(t, { rec: { id: 'r3', workId: 'aine' }, person: t.persons[0], target: 'pen:ee', beliefs: [{ ...b[0], kind: 'fact' }], date: '1890-07-01' });
    assert.equal(f[0].kind, 'self_report', '只有公开说法支持的“确知”降为“本人说的”');
    const mp = I.manualPerception(t, { personId: 'theo', topic: '身份与背景', belief: '他是外国人', kind: 'fact', date: '1890-08-01', pennameId: 'ee' });
    assert.equal(mp.kind, 'inference');
    ok('作者公开说过的话：之后可以算“本人说的”，之前不行；“确知”降级；手记同样核对');
}

// 18. 整理包：自我认知、主角以为、别人的看法
{
    const t = base('bd'); t.currentDate = '1890-09-01';
    const b = B.normalizeBundle({ selfImage: [{ mode: 'claim', topic: '创作动机', text: '为长子说话', since: '1890-06-01', penname: 'E.E.' }],
        assumed: [{ person: '米尔博', topic: '思想倾向', belief: '觉得我说教' }, { circle: '评论界', belief: '评论界看不起我' }, { person: '不存在', belief: 'x' }],
        perceptions: [{ person: '古尔蒙', topic: '身份与背景', belief: '作者是女人', kind: 'fact', date: '1890-08-01' }] });
    const rep = B.applyBundle(t, b, {});
    assert.equal(t.selfImage[0].pennameId, 'ee');
    assert.equal(t.assumed.length, 2); assert.equal(t.assumed[1].circle, 'critics');
    assert.equal(t.perceptions[0].kind, 'inference', '整理包里的“确知”也要核对'); assert.equal(t.perceptions[0].origin, 'bundle');
    assert(rep.skipped.some(x => x.includes('不存在')));
    ok('整理包导入自我认知、主角以为（人物或圈子）、别人的看法（同样核对来源）');
}
// 19. 见报 ≠ 主角读到
{
    const t = base('kn'); t.currentDate = '1890-09-05';
    t.outlets.find(o => o.id === 'echo').userReads = true;
    const ev = (id, o, extra = {}) => ({ id, origin: 'engine', date: '1890-09-03', layer: 'review', outletId: o, workId: 'aine', pennameId: 'ee', personId: 'gour', polarity: -1, status: 'approved', flags: [], knownAt: '1890-09-03', ...extra });
    const a = ev('a', 'echo'), b = ev('b', 'merc'), c = ev('c', 'merc', { origin: 'manual' }), d = ev('d', 'merc', { seenAt: '1890-09-04' });
    const R = { ...S, knowPublic: 'reads', clipDays: 3 };
    assert(E.knownToUser(t, a, R), '常读的报刊当天读到');
    assert(!E.knownToUser(t, b, R) && E.knownSince(t, b, R) === '1890-09-06', '不常读的靠剪报，3 天后');
    assert(E.knownToUser(t, c, R), '剧情里录入的照旧算知道');
    assert(E.knownToUser(t, d, { ...S, knowPublic: 'marked' }), '标了读到的算');
    assert(!E.knownToUser(t, b, { ...S, knowPublic: 'marked' }) && !E.knownToUser(t, b, { ...R, clipDays: 0 }));
    assert(E.knownToUser(t, b, { ...S, knowPublic: 'all' }), '旧规则');
    t.ledger.push(a, b);
    const inj = buildInjection(t, null, R);
    const { workEntry } = await import('../src/lore.js');
    assert(!inj.includes('09-03 《法兰西信使》'), '没读到的不进“主角已知的反响”');
    assert(workEntry(t, t.works[0], R).content.includes('（主角还没读到）'), '世界书里照样有（别人知道），但标明主角没读到');
    ok('见报 ≠ 主角读到：常读的当天、其余靠剪报几天后；剧情录入与标记的不受限；世界书标明主角没读到');
}

// 20. 世界书：没有发表日期或还没发表的作品不写；人物条目超长时先删最早读过的
{
    const L = await import('../src/lore.js');
    const t = base('lw'); t.currentDate = '1890-05-01';
    t.works.push({ id: 'draft', title: '未刊稿', pennameId: 'ee', form: 'essay', outletId: '', pubDate: '', themes: [] });
    const lines = ['头', ...Array.from({ length: 30 }, (_, i) => `- 《作品${i}》：` + '很长的看法'.repeat(10)), '尾'];
    const f = L.fitLore(lines, 600);
    assert(f.length <= 600 && f.includes('从略') && f.includes('作品29') && !f.includes('作品0》'));
    const want = [];
    globalThis.SillyTavern = { getContext: () => ({ loadWorldInfo: async () => ({ entries: {} }), saveWorldInfo: async (n, d) => { want.push(...Object.values(d.entries).map(e => e.comment)); }, chatMetadata: {} }) };
    await L.syncLore(t, { ...S, loreBook: 'x', loreBindChat: false });
    delete globalThis.SillyTavern;
    assert(!want.some(x => x.includes('未刊稿')) && !want.some(x => x.includes('石田日记')), '草稿和尚未发表的不写进世界书');
    ok('世界书不写草稿和尚未发表的作品；人物条目超长时先省略最早读过的作品');
}

// 21. 同一天改写：小改不回滚，大改回滚；“不晚于”可以给最早日期；传闻注入有上限
{
    const { textSig, sigSim } = await import('../src/rollback.js');
    const a = '1890年9月2日，米尔博收到了《生者与死亡》第三册，他在书房里读了一下午，傍晚写了回信。';
    const b = a.replace('一下午', '一个下午');
    const c = '1890年9月2日，邮差没有来。第三册在路上耽搁了，米尔博整天在花园里侍弄鸢尾，什么也没读。';
    assert(sigSim(textSig(a), textSig(b)) >= 0.6, '改几个字');
    assert(sigSim(textSig(a), textSig(c)) < 0.6, '同一天，事情完全不同');
    const t = base('nl');
    const w = { id: 'w', pubDate: '1890-06-23', datePrecision: 'noLaterThan', dateFrom: '1890-06-20' };
    for (let i = 0; i < 20; i++) { t.seed = 'nl' + i; const d = E.effectivePubDate(t, w); assert(cmp(d, '1890-06-20') >= 0 && cmp(d, '1890-06-23') <= 0); }
    t.rumors = Array.from({ length: 9 }, (_, i) => ({ text: '传闻' + i, strength: 0.3 + i * 0.05 }));
    const inj = buildInjection(t, null, { ...S, injectMaxRumors: 3 });
    assert(inj.includes('传闻8') && inj.includes('传闻6') && !inj.includes('传闻5'));
    ok('同一天大改会回滚、小改不会；“不晚于”的日期落在给定区间；传闻按热度只注入前几条');
}
// 22. 不看报的主角：只算聊天里提到或标了的；聊天提到推演里的那篇，对上并标读到，回滚重推也保留
{
    const M = { ...S, knowPublic: 'marked' };
    let t, ev;
    for (let i = 0; i < 40 && !ev; i++) {
        t = base('nr' + i);
        takeSnapshot(t, 5, '1890-09-01');
        E.advanceTo(t, '1890-09-01', S, null);
        ev = t.ledger.find(e => e.origin === 'engine' && e.status === 'approved' && E.LAYERS[e.layer]?.public && e.layer !== 'reader_letters' && e.layer !== 'mentions' && e.personId);
    }
    assert(ev, '样本里要有自动入账的公开评论');
    assert(!E.knownToUser(t, ev, M), '不看报：推演出的文章主角不知道');
    const mt = t.ledger.find(e => e.layer === 'mentions');
    if (mt) assert(!E.knownToUser(t, mt, { ...S, knowPublic: 'reads', clipDays: 0 }), '没有剪报服务，转载汇总也不知道');
    const n0 = t.ledger.length;
    const p = t.persons.find(x => x.id === ev.personId), w = t.works.find(x => x.id === ev.workId), o = t.outlets.find(x => x.id === ev.outletId);
    const rep = B.applyBundle(t, B.normalizeBundle({ reactions: [{ date: ev.date, layer: ev.layer, person: p.name, work: w.title, outlet: o?.name, polarity: ev.polarity, summary: '聊天里提到的那篇' }] }), {});
    assert.equal(t.ledger.length, n0, '没有另记一条');
    assert(ev.seenAt && E.knownToUser(t, ev, M), '对上了，标为主角已读到');
    assert(rep.lines.some(x => x.includes('就是推演里的那一篇')));
    rollbackFrom(t, 5); E.advanceTo(t, '1890-09-01', S, null);
    const again = t.ledger.find(e => e.key === ev.key);
    assert(again && again.seenAt, '回滚重推后“已读到”还在');
    ok('不看报的主角：推演出的文章不算知道；聊天里提到的会对上推演里的那篇并标读到（回滚重推也保留）');
}
// 23. 关系网：双向关系、按日期画、路径只在每一跳真的传过话时才算“已传到”
{
    const { networkData } = await import('../src/views.js');
    const t = base('rw'); t.currentDate = '1890-09-01';
    const P = id => t.persons.find(p => p.id === id);
    P('vin').relations = [{ to: 'theo', type: 'family' }];
    P('mir').relations = [{ to: 'gour', type: 'met', closeness: 0, frequency: 'rare', since: '1890-05-13', basis: 'story', evidence: '05-13 茶室同桌' }];
    P('gour').relations = [{ to: 'theo', type: 'friend', since: '1890-10-01' }];
    assert(E.relationsOf(t, P('theo')).some(r => r.to === 'vin' && r.reverse), '家人默认双方都算');
    assert(!E.relationsOf(t, P('gour')).some(r => r.to === 'mir'), '单向关系不反过来算');
    const d1 = networkData(t, { asOf: '1890-05-01' }), d2 = networkData(t, { asOf: '1890-06-01' });
    const has = (d, a, b) => d.edges.some(e => e.kind === 'rel' && [e.a, e.b].sort().join() === [a, b].sort().join());
    assert(!has(d1, 'mir', 'gour') && has(d2, 'mir', 'gour'), '5 月 13 日之前还没见过面');
    assert(!has(d2, 'gour', 'theo'), '10 月才开始的关系 9 月不画');
    const b = B.normalizeBundle({ persons: [{ name: 'X', relations: [{ to: 'Y', type: 'met', basis: '推测', evidence: 'e', mutual: true }] }] });
    assert.equal(b.persons[0].relations[0].basis, 'guess'); assert.equal(b.persons[0].relations[0].mutual, true);
    // 路径：米尔博—古尔蒙—（无）；梵高—提奥 一跳
    t.recommends = { aine: { theo: { date: '1890-07-01', by: 'vin', byName: '文森特', polarity: 1 } } };
    const ps = E.findPaths(t, 'vin', 'theo', { asOf: '1890-09-01' });
    assert(ps[0].ids.length === 2 && ps[0].realized, '一跳且真的谈起过');
    const ps2 = E.findPaths(t, 'vin', 'theo', { asOf: '1890-06-01' });
    assert(!ps2[0].realized, '6 月还没谈起');
    assert(!E.findPaths(t, 'mir', 'theo', { asOf: '1890-09-01' }).length, '没有路径就照实说');
    ok('关系网：家人双向、单向不反推；按日期只画有效关系；路径分清“有关系”和“真的传过话”');
}
// 24. AI 查人物关系：只收人物表里的真实人物；已有的、之后才开始的不收；只进待确认
{
    const R = await import('../src/relsuggest.js');
    const t = base('rs'); t.currentDate = '1890-09-01';
    const P = id => t.persons.find(p => p.id === id);
    P('theo').real = false;
    P('vin').relations = [{ to: 'mir', type: 'salon' }];
    const mirName = P('mir').name, gourName = P('gour').name, vinName = P('vin').name, theoName = P('theo').name;
    globalThis.SillyTavern = { getContext: () => ({ generateRaw: async () => JSON.stringify({
        relations: [
            { from: mirName, to: gourName, type: 'friend', closeness: 2, mutual: true, since: '1885', evidence: '互相称赞', source: '书信集', certainty: 'documented' },
            { from: vinName, to: mirName, type: 'friend', certainty: 'likely' },
            { from: mirName, to: '莫奈', type: 'friend', certainty: 'documented' },
            { from: gourName, to: theoName, type: 'friend', certainty: 'documented' },
            { from: gourName, to: mirName, type: 'rival', since: '1891-03-01', certainty: 'documented' },
            { from: gourName, to: vinName, type: 'salon', certainty: 'speculative' },
        ],
        intermediaries: [{ name: '古斯塔夫·热弗鲁瓦', originalName: 'Gustave Geffroy', connects: [mirName], why: '常见面', certainty: 'likely' }],
    }) }) };
    const r = await R.suggestRelations(t, { to: '1890-09-01', era: null, settings: { apiMode: 'st' } });
    delete globalThis.SillyTavern;
    assert.equal(r.out.length, 2, '只收两条：米尔博→古尔蒙、古尔蒙→梵高');
    const a = r.out.find(x => x.fromId === 'mir');
    assert(a.rel.basis === 'history' && a.rel.since === '1885-01-01' && a.rel.mutual && a.rel.evidence.startsWith('AI 提供，未联网核实'));
    assert.equal(r.out.find(x => x.fromId === 'gour').rel.basis, 'guess');
    assert(r.skipped.some(x => x.includes('莫奈')) && r.skipped.some(x => x.includes('虚构')) && r.skipped.some(x => x.includes('已有')) && r.skipped.some(x => x.includes('之后才开始')));
    assert(t.personSuggestions.some(x => x.kind === 'intermediary' && x.confidence === 'medium'));
    assert(!(P('mir').relations || []).some(x => x.to === 'gour'), '没采纳之前不写进关系');
    R.acceptRelSuggestion(t, a);
    assert(P('mir').relations.some(x => x.to === 'gour' && x.basis === 'history'));
    assert(E.relationsOf(t, P('gour')).some(x => x.to === 'mir'), '双方都算：古尔蒙那边也生效');
    ok('AI 查人物关系：只收表里的真实人物，已有/之后才开始的不收；中转人物进推荐；采纳才写进关系');
}
// 25. 题材兴趣不再一沾边就九成；月刊没填出刊日标“约某月号”；书讯多半不署名；刊物周期改了能重排
{
    const p = { interests: ['女权', '家庭法', '社会改革'] };
    assert(E.interestOf(p, ['宪制', '法院', '讽刺', '寡妇', '社会改革']) < 0.4, '只沾一个边');
    assert(E.interestOf(p, ['女权', '家庭法', '社会改革']) > 0.7, '正中核心');
    const t = base('mo'); t.currentDate = '1890-09-01';
    const o = t.outlets.find(x => x.id === 'merc'); o.periodicity = 'monthly'; o.monthDays = [];
    assert.equal(E.approxIssue(t, { outletId: 'merc', date: '1890-07-01' }), '7 月号');
    o.monthDays = [1]; assert.equal(E.approxIssue(t, { outletId: 'merc', date: '1890-07-01' }), null, '填了出刊日就准了');
    let un = 0, n = 0;
    let nr = 0, unr = 0;
    for (let i = 0; i < 40; i++) { const u = base('un' + i); E.advanceTo(u, '1890-09-01', S, null); for (const e of u.ledger) if (e.origin === 'engine' && ['notice', 'echo'].includes(e.layer)) { n++; if (e.unsigned) un++; } else if (e.origin === 'engine' && e.layer === 'review') { nr++; if (e.unsigned) unr++; } }
    assert(n >= 2 && un >= 1 && (nr === 0 || unr / nr < 0.5), `书讯/短讯多半不署名（${un}/${n}），书评多署名（${unr}/${nr}）`);
    const { buildInjection: bi } = await import('../src/inject.js');
    const u = base('un0'); E.advanceTo(u, '1890-09-01', S, null);
    const ev = u.ledger.find(e => e.unsigned && e.status === 'approved' && E.LAYERS[e.layer]?.public);
    if (ev) { ev.seenAt = ev.date; const inj = bi(u, null, { ...S, injectMaxItems: 50 }); assert(inj.includes('（未署名）')); }
    // 改周期后重排
    const r = base('ro'); E.advanceTo(r, '1890-09-01', S, null);
    const oid = (r.ledger.find(e => e.origin === 'engine' && e.status !== 'approved' && e.outletId && e.receptionId) || {}).outletId;
    if (oid) { const before = r.ledger.filter(e => e.outletId === oid && e.status === 'approved').length; const k = E.rerollOutlet(r, oid); assert(k > 0); assert.equal(r.ledger.filter(e => e.outletId === oid && e.status === 'approved').length, before, '已入账的不动'); }
    ok('题材兴趣递减计算；月刊没填出刊日标“约某月号”；书讯多半以刊物名义不署名；改了刊物周期能重排未入账的反响');
}
// 26. 名声拆成知名度与评价：批评也让人知道；读者来信按封数递增；四篇好评不直接“备受推崇”；署名对不上的能查出并修复
{
    const t = base('fm'); t.currentDate = '1890-09-01';
    const mk = (id, layer, pol, extra = {}) => ({ id, origin: 'manual', date: '1890-06-0' + (t.ledger.length % 9 + 1), layer, personId: 'gour', outletId: 'merc', workId: 'aine', pennameId: 'ee', polarity: pol, status: 'approved', flags: [], ...extra });
    t.ledger.push(mk('n1', 'review', -1), mk('n2', 'polemic', -1));
    E.recomputeReputation(t);
    const c = t.outlets.find(o => o.id === 'merc').circle;
    const r1 = t.reputation.ee[c];
    assert(r1.fame > 0.4 && E.esteemLabel(r1) !== '口碑不错', '被批评也有知名度，评价偏坏');
    const t2 = base('fm2');
    t2.ledger.push({ ...mk('a', 'reader_letters', 0, { count: 82 }) }, { ...mk('b', 'reader_letters', 0, { count: 20 }) });
    E.recomputeReputation(t2);
    const [a, b] = ['a', 'b'].map(id => t2.ledger.find(e => e.id === id).repApplied.fame);
    assert(a > b * 1.2, `82 封比 20 封多（${a} vs ${b}）`);
    const t3 = base('fm3');
    for (let i = 0; i < 4; i++) t3.ledger.push(mk('p' + i, 'review', 1));
    E.recomputeReputation(t3);
    assert.notEqual(E.esteemLabel(t3.reputation.ee[c]), '备受推崇', '四篇好评是口碑不错，不是备受推崇');
    t3.ledger[0].pennameId = 'ghost'; E.recomputeReputation(t3);
    assert.equal(E.repOrphans(t3).length, 1); E.fixRepOrphans(t3); assert.equal(E.repOrphans(t3).length, 0);
    ok('名声拆成知名度与评价：批评也让人知道、读者来信按封数递增、好评取平均不累加；署名对不上的能查出并修复');
}
// 27. 同一份整理包导入两次：阅读记录不重复、不多出推演事件；你手动录的阅读记录保留
{
    const t = base('ri'); t.currentDate = '1890-09-01';
    const P = t.persons[0], W = t.works[0];
    const pack = { readings: [{ person: P.name, work: W.title, date: '1890-06-01', read: 'finished' }], reactions: [] };
    B.applyBundle(t, B.normalizeBundle(pack), {});
    const n1 = t.receptions.length, l1 = t.ledger.length;
    const rep = B.applyBundle(t, B.normalizeBundle(pack), {});
    assert.equal(t.receptions.length, n1, '阅读记录不重复'); assert.equal(t.ledger.length, l1, '不多出推演事件');
    assert(rep.lines.some(x => x.includes('已存在')));
    assert(B.previewBundle(t, B.normalizeBundle(pack)).items.readings[0].exists, '预览也标“已存在”');
    // 新版改了日期：替换旧的整理包记录
    B.applyBundle(t, B.normalizeBundle({ readings: [{ ...pack.readings[0], date: '1890-06-05' }], reactions: [] }), {});
    assert.equal(t.receptions.filter(r => r.personId === P.id && r.workId === W.id).length, 1);
    assert.equal(t.receptions.find(r => r.personId === P.id && r.workId === W.id).readDate, '1890-06-05');
    // 手动录的不被整理包覆盖
    const mine = t.receptions.find(r => r.personId === P.id && r.workId === W.id); mine.fromBundle = false;
    const rep3 = B.applyBundle(t, B.normalizeBundle({ readings: [{ ...pack.readings[0], date: '1890-07-01' }], reactions: [] }), {});
    assert.equal(mine.readDate, '1890-06-05'); assert(rep3.skipped.some(x => x.includes('保留你的')));
    ok('同一份整理包导入两次不重复；新版改了日期会替换旧的整理包记录；你手动录的保留');
}
// 28. 隐藏楼层仍是剧情：整理与回溯会读；酒馆自己的系统提示不算
{
    const { isStoryMessage } = await import('../src/util.js');
    const hidden = { name: '勒鲁', is_user: true, is_system: true, mes: '1890年4月3日，我把稿子寄给了瓦莱特。', extra: {} };
    const sys = { name: 'SillyTavern System', is_system: true, mes: '欢迎', extra: { type: 'welcome' } };
    const nar = { name: '旁白', is_system: true, mes: '雨下了一整夜。', extra: { type: 'narrator' } };
    assert(isStoryMessage(hidden) && !isStoryMessage(hidden, false) && !isStoryMessage(sys) && isStoryMessage(nar));
    const txt = B.chatToText([hidden, sys, { name: 'x', mes: '正文' }]);
    assert(txt.includes('寄给了瓦莱特') && !txt.includes('欢迎'));
    assert(!B.chatToText([hidden], false).includes('瓦莱特'));
    ok('隐藏的楼层照样算剧情（可在设置里关掉）；酒馆的系统提示不算');
}
// 29. 创作构想与灵感讨论：只有在场的人知道；不进名声/阅读/反响；关联作品后只作背景，不保证好评
{
    const I = await import('../src/ideas.js');
    const { personEntry } = await import('../src/lore.js');
    const t = base('idea'); t.currentDate = '1890-05-02';
    const pack = {
        creativeProjects: [{ title: '变性小说（暂名）', stage: 'planning', premise: '未来的医生记录一次性别转换', forms: '2100 年医生手记 / 2030 年书信体' }],
        ideaDiscussions: [
            { project: '变性小说（暂名）', date: '1890-04-30', place: '马车上', ref: 'AM0509', present: ['提奥'], points: [{ by: '提奥', kind: 'suggestion', text: '写成 2100 年医生的手记' }, { by: '主角', kind: 'idea', text: '激素与前臂皮瓣' }] },
            { project: '变性小说（暂名）', date: '1890-05-01', place: '里沃利街茶室', ref: 'AM0515', present: ['米尔博'], points: [{ by: '米尔博', kind: 'objection', text: '要分清商业诱导与自主选择' }] },
        ],
    };
    const nb = B.normalizeBundle(pack);
    const pv = B.previewBundle(t, nb);
    assert.equal(pv.counts.creativeProjects.new, 1); assert.equal(pv.counts.ideaDiscussions.new, 2);
    const nLedger = t.ledger.length, nRec = (t.receptions || []).length, nWorks = t.works.length;
    B.applyBundle(t, nb, {});
    assert.equal(t.projects.length, 1); assert.equal(t.ideaTalks.length, 2);
    assert.equal(t.ledger.length, nLedger, '不产生反响'); assert.equal((t.receptions || []).length, nRec, '不产生阅读'); assert.equal(t.works.length, nWorks, '不算作品');
    assert(t.ideaTalks.every(x => x.points.every(p => p.adopted === 'pending')), '采纳状态默认未定');
    assert.equal(t.projects[0].since, '1890-04-30');
    // 只有在场的人知道
    assert.equal(I.ideasKnownBy(t, 'theo', '1890-05-02')[0].talks.length, 1);
    assert.equal(I.ideasKnownBy(t, 'mir', '1890-05-02')[0].talks.length, 1, '米尔博只知道他在场的那次');
    assert.equal(I.ideasKnownBy(t, 'gour', '1890-05-02').length, 0, '不在场的人不知道');
    assert.equal(I.ideasKnownBy(t, 'mir', '1890-04-30').length, 0, '讨论之前不知道');
    assert(!JSON.stringify(I.ideasKnownBy(t, 'mir', '1890-05-02')).includes('医生的手记'), '米尔博不知道提奥那次聊的');
    assert(personEntry(t, t.persons.find(p => p.id === 'theo')).content.includes('还没写'));
    assert(!personEntry(t, t.persons.find(p => p.id === 'gour')).content.includes('变性'));
    // 没关联作品：读别的书时不带
    assert.equal(I.ideaLines(t, t.persons.find(p => p.id === 'mir'), '1890-09-01', { workId: 'aine' }).length, 0);
    // 关联作品后：给背景，并明说不保证好评
    t.projects[0].workId = 'aine';
    const L = I.ideaLines(t, t.persons.find(p => p.id === 'mir'), '1890-09-01', { workId: 'aine', knowsPen: false }).join('\n');
    assert(L.includes('商业诱导') && L.includes('不是加分项') && L.includes('认不出'));
    // 再导入一次不重复；你改过的采纳状态不被覆盖回未定
    t.ideaTalks[1].points[0].adopted = 'adopted';
    B.applyBundle(t, B.normalizeBundle(pack), {});
    assert.equal(t.ideaTalks.length, 2); assert.equal(t.ideaTalks[1].points.length, 1); assert.equal(t.ideaTalks[1].points[0].adopted, 'adopted');
    E.recomputeReputation(t);
    assert(!Object.keys(t.reputation || {}).length || Object.values(t.reputation).every(c => Object.values(c).every(r => !r.fame)), '不影响名声');
    ok('灵感讨论只让在场的人知道；不算作品、不进阅读反响名声；关联作品后只当背景，不保证好评');
}
// 30. 讨论里顺带提起别的构想：在场者只知道有这么个构想，不知道内容；答应帮忙可记“已兑现”
{
    const I = await import('../src/ideas.js');
    const t = base('idea2'); t.currentDate = '1890-05-25';
    B.applyBundle(t, B.normalizeBundle({
        creativeProjects: [{ title: '性别小说', premise: '2030 年医学改变生理性别' }, { title: '反素食随笔', order: '等《共和国的门》写完再写' }],
        ideaDiscussions: [
            { project: '性别小说', date: '1890-05-01', present: ['米尔博'], points: [{ by: '米尔博', kind: 'objection', text: '区分商业诱导与自主' }] },
            { project: '反素食随笔', date: '1890-05-23', present: ['米尔博', '古尔蒙'], mentions: ['性别小说'], points: [{ by: '古尔蒙', kind: 'promise', text: '替他记下纲要，到时候来催稿', adopted: 'pending' }, { by: '米尔博', kind: 'remark', text: '担心又被新点子挤掉，像那部性别小说' }] },
            { project: '反素食随笔', date: '1890-05-24', present: ['提奥'], points: [{ by: '文森特', kind: 'deed', text: '送来催稿插画', adopted: 'fulfilled' }] },
        ],
    }), {});
    assert.equal(t.projects.length, 2); assert.equal(t.projects[1].order, '等《共和国的门》写完再写');
    const g = I.ideasKnownBy(t, 'gour', '1890-05-25');
    const sex = g.find(k => k.project.title === '性别小说');
    assert(sex && !sex.talks.length && sex.heardOf.length === 1, '古尔蒙只听人提起过性别小说');
    t.projects[0].workId = 'aine';
    const L = I.ideaLines(t, t.persons.find(p => p.id === 'gour'), '1890-09-01', { workId: 'aine' }).join('\n');
    assert(L.includes('具体设定和讨论内容他不知道') && !L.includes('2030'), '只知道有这么个构想，不知道内容');
    assert(I.ideasKnownBy(t, 'vin', '1890-05-25').length === 1, '送插画的人当然知道');
    assert.equal(t.ideaTalks[2].points[0].adopted, 'fulfilled');
    assert(I.ideasKnownBy(t, 'mir', '1890-05-25').find(k => k.project.title === '性别小说').talks.length === 1, '米尔博在场过，不降成只听说');
    ok('顺带提起的构想：在场者只知道有这么回事；答应帮忙与兑现可以记');
}
// 31. 回溯分段：按 100 楼一段要真的分出很多段；顺口提到的未来日期（交稿期、作品名里的年份）不能把后面全吞掉
{
    const { planFloorSegments } = await import('../src/segments.js');
    const chat = [];
    let d = '1890-04-01';
    for (let i = 0; i < 4551; i++) {
        if (i % 30 === 0 && i) d = addDays(d, 1);
        const [y, m, dd] = d.split('-').map(Number);
        let mes = `${y}年${m}月${dd}日，巴黎。` + '正文'.repeat(50);
        if (i === 950) mes = `${y}年${m}月${dd}日。门德斯说：1890年9月4日之前务必交稿。`; // 顺口一提的未来日期
        if (i === 1200) mes = '他翻开《1999年12月31日》的手稿。' + mes; // 作品名里的年份
        if (i % 7 === 3) mes = '（没有日期的一楼）';
        chat.push({ name: i % 2 ? 'x' : '勒鲁', is_user: !(i % 2), mes, extra: {} });
    }
    const target = d;
    const r = planFloorSegments(chat, { by: 'floors', size: 100, first: '1890-04-11', target, headChars: 160 });
    assert(r.segs.length > 30, `应该分成很多段，实际 ${r.segs.length}`);
    assert(r.rejected.some(x => x.i === 950), '交稿日期被当成顺口一提');
    for (let k = 1; k < r.segs.length; k++) assert(cmp(r.segs[k].endDate, r.segs[k - 1].endDate) > 0);
    assert(r.segs.every(g => g.floors <= 200), '没有哪一段吞掉一大片楼层');
    ok(`回溯按 100 楼分段：${r.segs.length} 段；顺口提到的未来日期不会把后面全吞掉`);
}
// 32. 只读摘要：有 <Narrative_Matrix> 的楼只取摘要，并标上从正文认出的故事日期；没有摘要的楼读全文
{
    const { extractSummary } = await import('../src/util.js');
    const mx = '<details><summary>✧ 🧬 叙事矩阵 🧬 ✧</summary>\n<Narrative_Matrix>\n[Sequence ID]: #26\n[Coordinates]: Day 231 (傍晚 18:05)\n[Synopsis]: 瓦尼耶书店学徒送来急条。\n</Narrative_Matrix>\n</details>';
    assert(extractSummary(mx).includes('瓦尼耶') && !extractSummary(mx).includes('details'));
    assert.equal(extractSummary('没有摘要'), '');
    const msgs = [
        { name: '勒鲁', is_user: true, mes: '我拆开便条。', extra: {} },
        { name: 'GM', mes: '1890年8月30日（星期六）傍晚，马索大街。' + '长长的正文'.repeat(400) + mx, extra: {} },
    ];
    const t = B.chatToText(msgs, true, { source: 'summary' });
    assert(t.includes('【故事日期 1890-08-30】') && t.includes('本楼摘要') && t.includes('我拆开便条') && !t.includes('长长的正文'));
    assert(t.length < B.chatToText(msgs).length / 3);
    const cov = B.summaryCoverage(msgs);
    assert.equal(cov.withSummary, 1); assert.equal(cov.total, 2);
    ok('只读摘要：取 <Narrative_Matrix> 里的内容，标上故事日期；主角发言照旧读全文');
}
// 33. 回溯可以指定起止日期：从中途开始时，之前推出来的阅读和印象原样保留；可以只推到较早的日期
{
    const SS = { ...S, autoApprove: 'none' };
    const bf = base('part'); bf.currentDate = '1890-09-01';
    const b = E.backfillBegin(bf, SS, null, { mode: 'all' });
    for (const d of ['1890-06-15', '1890-08-01', b.to]) E.backfillStep(bf, SS, null, d);
    E.backfillEnd(bf);
    const F = '1890-05-10';
    const before = JSON.stringify(bf.receptions.filter(r => [r.contactDate, r.readDate].filter(Boolean).sort().pop() < F).map(r => [r.id, r.read, r.readDate]).sort());
    const impBefore = JSON.stringify(Object.values(bf.impressions.ee || {}).flat().filter(x => x.date < F).map(x => x.date + x.workId).sort());
    const nAfter = bf.receptions.filter(r => (r.contactDate || r.readDate) >= F).length;
    const b2 = E.backfillBegin(bf, SS, null, { mode: 'all', from: F, to: '1890-08-15' });
    assert(b2.partial && b2.from === F && b2.to === '1890-08-15');
    assert.equal(bf.currentDate, '1890-05-09');
    assert.equal(JSON.stringify(bf.receptions.filter(r => [r.contactDate, r.readDate].filter(Boolean).sort().pop() < F).map(r => [r.id, r.read, r.readDate]).sort()), before, '起点以前的阅读原样保留');
    assert(Object.values(bf.impressions.ee || {}).flat().every(x => x.date < F), '起点以后的印象清掉重推');
    E.backfillStep(bf, SS, null, '1890-08-15');
    E.backfillEnd(bf);
    assert.equal(bf.currentDate, '1890-08-15', '只推到指定的终点');
    assert.equal(JSON.stringify(Object.values(bf.impressions.ee || {}).flat().filter(x => x.date < F).map(x => x.date + x.workId).sort()), impBefore);
    const nAfter2 = bf.receptions.filter(r => (r.contactDate || r.readDate) >= F).length;
    assert(nAfter > 0 && nAfter2 > 0, `起点以后重新推出了阅读（原来 ${nAfter} 条，现在 ${nAfter2} 条）`);
    ok('回溯可以指定从哪天到哪天：起点以前的经过原样保留，只重推起点以后');
}
// 34. 构想关联作品后：发表日没到是“已投稿”，到了自动变“已发表”
{
    const I = await import('../src/ideas.js');
    const t = base('stage'); t.currentDate = '1890-04-10';
    B.applyBundle(t, B.normalizeBundle({ creativeProjects: [{ title: '长子构想', work: '长子' }] }), {});
    assert.equal(t.projects[0].stage, 'submitted');
    t.currentDate = '1890-04-20'; I.syncStages(t);
    assert.equal(t.projects[0].stage, 'published');
    ok('构想关联作品：未到发表日是“已投稿”，到了自动变“已发表”');
}
// 35. 日期跳错：整理包里写未来的作品不会把故事日期带过去；改回日期时清掉跳错之后推出来的东西
{
    const t = base('wild'); t.currentDate = '1890-05-01';
    const a = B.normalizeBundle({ storyDate: '1890-05-03' }), c = B.normalizeBundle({ storyDate: '2030-06-01' });
    const m = B.mergeBundles(B.mergeBundles(null, c), a); // 先来的那段是 2030
    const pv = B.previewBundle(t, m);
    assert(pv.warnings.some(w => w.includes('2030-06-01')), '提示忽略了离谱的日期');
    B.applyBundle(t, m, {});
    assert.equal(t.currentDate, '1890-05-03', '采用不离谱的那个日期');
    assert(B.storyDateSuspicious({ currentDate: '1890-05-01' }, { storyDate: '2030-01-01' }));
    // 跳错了再改回
    const SS = { ...S, autoApprove: 'minor' };
    E.advanceTo(t, '1890-09-01', SS, null);
    const nEv = t.ledger.filter(e => e.origin === 'engine' && e.date > '1890-06-01').length;
    const n = E.countAfter(t, '1890-06-01');
    assert.equal(n.events, nEv);
    E.rewindTo(t, '1890-06-01');
    assert.equal(t.currentDate, '1890-06-01');
    assert(!t.ledger.some(e => e.origin === 'engine' && e.date > '1890-06-01'));
    assert(!t.receptions.some(r => r.origin !== 'manual' && [r.contactDate, r.readDate].filter(Boolean).sort().pop() > '1890-06-01'));
    assert(Object.values(t.impressions || {}).every(pm => Object.values(pm).flat().every(x => x.date <= '1890-06-01')));
    E.advanceTo(t, '1890-07-01', SS, null);
    ok('写未来的作品不会把故事日期带过去；日期改回时清掉跳错之后推出来的东西，之后照常推进');
}
// 36. 整理包不能把已有作品的首次发表日往后挪（AI 常把合订本、单行本的日期当首发）
{
    const t = base('pubguard'); t.currentDate = '1890-11-01';
    const w = t.works.find(x => x.id === 'aine'); const old = w.pubDate;
    const nb = B.normalizeBundle({ works: [{ title: w.title, pubDate: '1890-10-26' }] });
    assert(B.previewBundle(t, nb).warnings.some(x => x.includes('保留较早的')));
    B.applyBundle(t, nb, {});
    assert.equal(w.pubDate, old, '不往后挪');
    B.applyBundle(t, B.normalizeBundle({ works: [{ title: w.title, pubDate: '1890-04-01' }] }), {});
    assert.equal(w.pubDate, '1890-04-01', '往前更正照收');
    ok('整理包不会把已有作品的首次发表日往后挪');
}
// 37. 推测作者背景：看法提示词里有“不要从专业知识猜具体职业”的规则，并列出他读过的这个署名的全部作品
{
    const A = await import('../src/analysis.js');
    const t = base('bg'); t.currentDate = '1890-09-01';
    E.advanceTo(t, '1890-09-01', S, null);
    const r = t.receptions.find(x => ['finished', 'skimmed'].includes(x.read));
    const other = t.receptions.filter(x => x.personId === r.personId && x.id !== r.id && ['finished', 'skimmed'].includes(x.read));
    const pen = t.works.find(w => w.id === r.workId).pennameId;
    const list = A.readListOf(t, r.personId, r.id, pen, '1890-12-31');
    assert.equal(list.length, other.filter(x => t.works.find(w => w.id === x.workId).pennameId === pen).length);
    const { BACKGROUND_RULE } = await import('../src/perception.js');
    assert(BACKGROUND_RULE.includes('不要猜具体职业'));
    ok('推测作者背景：不从专业知识猜具体职业；列出他读过的这个署名的全部作品');
}
console.log('回归测试全部通过');
