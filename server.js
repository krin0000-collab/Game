const express = require('express'), http = require('http'), os = require('os'), QR = require('qrcode');
const app = express(), srv = http.createServer(app), io = require('socket.io')(srv);
const PORT = process.env.PORT || 3000;
app.use(express.static(__dirname + '/public'));
app.get('/', (q, r) => r.redirect('/host.html'));
app.get('/play', (q, r) => r.redirect('/player.html'));

const nodeList = [
  ['BKK','กรุงเทพฯ','กรุงเทพมหานคร',13.75,100.50],['AYA','อยุธยา','พระนครศรีอยุธยา',14.35,100.57],
  ['NSN','นครสวรรค์','นครสวรรค์',15.70,100.14],['PHS','พิษณุโลก','พิษณุโลก',16.82,100.26],
  ['LPG','ลำปาง','ลำปาง',18.29,99.49],['CNX','เชียงใหม่','เชียงใหม่',18.79,98.98],
  ['CRI','เชียงราย','เชียงราย',19.91,99.83],['NMA','โคราช','นครราชสีมา',14.97,102.10],
  ['KKC','ขอนแก่น','ขอนแก่น',16.43,102.83],['UDN','อุดรธานี','อุดรธานี',17.41,102.79],
  ['UBN','อุบลฯ','อุบลราชธานี',15.24,104.85],['LCB','แหลมฉบัง','ชลบุรี',13.08,100.88],
  ['RYG','ระยอง','ระยอง',12.68,101.27],['HHN','หัวหิน','ประจวบคีรีขันธ์',12.57,99.96],
  ['SRT','สุราษฎร์ฯ','สุราษฎร์ธานี',9.14,99.33],['HDY','หาดใหญ่','สงขลา',7.0,100.47],
  ['PKT','ภูเก็ต','ภูเก็ต',7.88,98.39]];
const nodes = {}; nodeList.forEach(([id,name,province,lat,lon]) => nodes[id] = { id,name,province,lat,lon });
const edges = [['BKK','AYA',80,'motorway'],['BKK','NMA',260,'motorway'],['BKK','LCB',120,'motorway'],['LCB','RYG',80,'motorway'],
  ['AYA','NSN',170,'highway'],['NSN','PHS',130,'highway'],['PHS','LPG',270,'highway'],['LPG','CNX',100,'highway'],
  ['CNX','CRI',190,'mountain'],['LPG','CRI',230,'highway'],['NMA','KKC',190,'highway'],['KKC','UDN',115,'highway'],
  ['NMA','UBN',270,'highway'],['PHS','KKC',300,'mountain'],['BKK','HHN',200,'highway'],['HHN','SRT',480,'highway'],
  ['SRT','HDY',320,'highway'],['SRT','PKT',280,'mountain'],['AYA','NMA',190,'highway'],['KKC','UBN',270,'highway']]
  .map(([from,to,km,roadType]) => ({ from,to,km,roadType }));
const outline = [[20.4,99.9],[19.3,97.9],[18.0,97.7],[16.7,98.5],[15.2,98.6],[13.0,99.0],[11.5,99.2],[10.0,98.6],[8.0,98.2],[6.7,99.7],[6.4,100.3],[6.3,101.2],[6.9,101.8],[7.8,100.3],[9.3,99.9],[10.8,99.4],[12.4,99.9],[13.3,100.1],[13.5,100.6],[12.8,101.2],[12.2,102.0],[13.0,102.4],[14.3,102.7],[14.4,103.5],[14.3,105.0],[15.5,105.6],[16.5,105.2],[17.7,104.6],[18.3,104.0],[17.9,102.1],[19.0,101.3],[20.2,100.4]];
const vehicles = [
  { id:'pickup', name:'กระบะ 4 ล้อ', icon:'🛻', cap:2, speed:80, kmPerL:9, note:'เร็ว ประหยัด บรรทุกได้น้อย' },
  { id:'truck6', name:'รถ 6 ล้อ', icon:'🚚', cap:8, speed:70, kmPerL:5, note:'สมดุล' },
  { id:'trailer', name:'รถเทรลเลอร์', icon:'🚛', cap:30, speed:60, kmPerL:2.5, note:'บรรทุกได้มาก กินน้ำมัน' }];
const cfg = { nodes, edges, outline, vehicles };
const adj = {}; edges.forEach(e => { (adj[e.from] ||= []).push(e); (adj[e.to] ||= []).push(e); });
const edgeKey = (a, b) => [a, b].sort().join('--');
const edgeOf = (a, b) => edges.find(e => edgeKey(e.from, e.to) === edgeKey(a, b));
const COLORS = ['#38bdf8','#22c55e','#f59e0b','#ef4444','#a78bfa','#f472b6','#2dd4bf','#fb923c','#84cc16','#e879f9','#60a5fa','#facc15','#34d399','#f87171','#c084fc','#fdba74','#67e8f9','#bef264','#fda4af','#93c5fd'];
const TITLES = ['ส่งผลไม้ส่งออก','ส่งชิ้นส่วนรถยนต์','ส่งสินค้าอีคอมเมิร์ซ','ส่งยางพารา','ส่งข้าวสาร','ส่งอุปกรณ์การแพทย์'];

const G = { phase:'LOBBY', round:0, maxRounds:3, roundDurationSec:90, dieselPrice:32, minPlayers:11, maxPlayers:20,
  players:[], mission:null, traffic:{}, optimal:null, lastRoundResults:[], endAt:0, testMode:false, qrDataUrl:'', joinUrl:'', roomCode:'' };
G.roomCode = String(Math.floor(1000 + Math.random() * 9000));
let timer = null;

function lanIp() { for (const l of Object.values(os.networkInterfaces())) for (const i of l) if (i.family === 'IPv4' && !i.internal) return i.address; return 'localhost'; }
G.joinUrl = `http://${lanIp()}:${PORT}/player.html`;
QR.toDataURL(G.joinUrl, { margin: 1, width: 340 }).then(u => { G.qrDataUrl = u; push(); });

function evalPath(path, v, traffic, diesel) {
  let dist = 0, hours = 0, cost = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const e = edgeOf(path[i], path[i+1]), ev = traffic[edgeKey(path[i], path[i+1])];
    let sp = v.speed * (e.roadType === 'mountain' ? 0.7 : e.roadType === 'motorway' ? 1.15 : 1) / (ev ? ev.trafficMult : 1);
    dist += e.km; hours += e.km / sp;
    cost += (e.km / v.kmPerL) * diesel + (e.roadType === 'motorway' ? e.km * 0.9 : 0) + (ev?.extraCost || 0);
  }
  cost += hours * 120; // ค่าแรงคนขับ
  return { path, vehicleId: v.id, vehicleName: v.name, vehicleIcon: v.icon,
    totalDistance: Math.round(dist), totalCost: Math.round(cost), totalHours: Math.round(hours * 100) / 100 };
}
function allPaths(from, to) {
  const out = [];
  (function dfs(cur, path) {
    if (cur === to) { out.push([...path]); return; }
    if (path.length > 9) return;
    for (const e of adj[cur] || []) { const n = e.from === cur ? e.to : e.from; if (!path.includes(n)) { path.push(n); dfs(n, path); path.pop(); } }
  })(from, [from]);
  return out;
}
function solve(origin, dest, cargo, traffic) {
  let best = null, minCost = Infinity, minHours = Infinity;
  for (const p of allPaths(origin, dest)) for (const v of vehicles) {
    if (v.cap < cargo) continue;
    const r = evalPath(p, v, traffic, G.dieselPrice);
    minCost = Math.min(minCost, r.totalCost); minHours = Math.min(minHours, r.totalHours);
    if (!best || r.totalCost + r.totalHours * 200 < best.totalCost + best.totalHours * 200) best = r;
  }
  return { bestOverall: best, minCost, minHours };
}
function newMission() {
  const ids = Object.keys(nodes);
  for (let t = 0; t < 200; t++) {
    const o = ids[Math.floor(Math.random() * ids.length)], d = ids[Math.floor(Math.random() * ids.length)];
    if (o === d) continue;
    const cargo = [1.5, 3, 6, 10, 20][Math.floor(Math.random() * 5)];
    const traffic = {};
    for (let i = 0; i < Math.floor(Math.random() * 3); i++) {
      const e = edges[Math.floor(Math.random() * edges.length)];
      traffic[edgeKey(e.from, e.to)] = Math.random() < 0.5
        ? { road: 'ถนนสายหลัก', from: e.from, to: e.to, label: 'รถติดหนัก', trafficMult: 1.8, extraCost: 0 }
        : { road: 'ถนนสายหลัก', from: e.from, to: e.to, label: 'ซ่อมถนน/ค่าผ่านทางพิเศษ', trafficMult: 1.3, extraCost: 400 };
    }
    const opt = solve(o, d, cargo, traffic);
    if (!opt.bestOverall || opt.bestOverall.path.length < 4) continue;
    G.traffic = traffic; G.optimal = opt;
    G.mission = { title: TITLES[Math.floor(Math.random() * TITLES.length)], origin: o, destination: d, cargoTons: cargo,
      budget: Math.ceil(opt.bestOverall.totalCost * 1.3 / 100) * 100, deadlineHours: Math.ceil(opt.bestOverall.totalHours * 1.35 * 2) / 2 };
    return;
  }
}
function startRound() {
  G.round++; G.phase = 'PLANNING'; G.lastRoundResults = [];
  G.players.forEach(p => { p.submitted = false; p.plan = null; });
  newMission(); G.endAt = Date.now() + G.roundDurationSec * 1000;
  clearInterval(timer); timer = setInterval(() => {
    if (G.phase !== 'PLANNING') return clearInterval(timer);
    if (Date.now() >= G.endAt) closePlanning(); else push();
  }, 1000);
  push();
}
function closePlanning() {
  if (G.phase !== 'PLANNING') return;
  clearInterval(timer); const m = G.mission, o = G.optimal;
  const rows = G.players.filter(p => p.connected || p.plan).map(p => {
    const v = vehicles.find(x => x.id === p.plan?.vehicleId), path = p.plan?.path;
    const valid = v && path && path[0] === m.origin && path.at(-1) === m.destination && v.cap >= m.cargoTons &&
      path.every((n, i) => nodes[n] && (i === 0 || edgeOf(path[i-1], n)));
    if (!valid) return { id: p.id, name: p.name, color: p.color, missed: true, result: { path: [] }, score: { totalScore: 0 }, _p: p };
    const r = evalPath(path, v, G.traffic, G.dieselPrice);
    const overBudget = r.totalCost > m.budget, late = r.totalHours > m.deadlineHours;
    let s = 50 * Math.min(1, o.minCost / r.totalCost) + 50 * Math.min(1, o.minHours / r.totalHours);
    if (overBudget) s *= 0.5; if (late) s *= 0.5;
    return { id: p.id, name: p.name, color: p.color, missed: false, result: r, score: { totalScore: Math.round(s), overBudget, late }, _p: p };
  }).sort((a, b) => b.score.totalScore - a.score.totalScore);
  rows.forEach((r, i) => { r.roundRank = i + 1; r._p.totalScore += r.score.totalScore; r.totalScore = r._p.totalScore; delete r._p; });
  G.lastRoundResults = rows; G.phase = 'RACE'; push();
}
function view() {
  const { qrDataUrl, ...rest } = G;
  return { ...rest, qrDataUrl, timeRemaining: Math.max(0, (G.endAt - Date.now()) / 1000),
    players: G.players.map(p => ({ id: p.id, name: p.name, color: p.color, connected: p.connected, submitted: p.submitted, totalScore: p.totalScore })) };
}
function push() { io.emit('state', view()); }
function reset() { clearInterval(timer); Object.assign(G, { phase:'LOBBY', round:0, mission:null, traffic:{}, optimal:null, lastRoundResults:[] }); G.players.forEach(p => { p.totalScore = 0; p.submitted = false; p.plan = null; }); push(); }

io.on('connection', s => {
  s.emit('cfg', cfg); s.emit('state', view());
  s.on('player:join', ({ pid, name }) => {
    pid = String(pid || '').slice(0, 40); name = String(name || '').trim().slice(0, 16);
    let p = G.players.find(x => x.pid === pid);
    if (!p) {
      if (G.phase !== 'LOBBY') return s.emit('toast', 'เกมเริ่มแล้ว เข้าร่วมไม่ได้');
      if (G.players.length >= G.maxPlayers) return s.emit('toast', 'ห้องเต็มแล้ว');
      if (!name) return s.emit('toast', 'กรุณาใส่ชื่อ');
      p = { pid, id: 'p' + Math.random().toString(36).slice(2, 8), name, color: COLORS[G.players.length % COLORS.length], totalScore: 0, submitted: false, plan: null };
      G.players.push(p);
    }
    p.connected = true; s.data.pid = pid; s.emit('joined', { id: p.id }); push();
  });
  s.on('player:submit', plan => {
    const p = G.players.find(x => x.pid === s.data.pid);
    if (!p || G.phase !== 'PLANNING' || !Array.isArray(plan?.path)) return;
    p.plan = { path: plan.path.slice(0, 12).map(String), vehicleId: String(plan.vehicleId) }; p.submitted = true; push();
    if (G.players.filter(x => x.connected).every(x => x.submitted)) closePlanning();
  });
  s.on('disconnect', () => { const p = G.players.find(x => x.pid === s.data.pid); if (p) { p.connected = false; push(); } });
  s.on('host:settings', c => { if (G.phase !== 'LOBBY') return;
    G.dieselPrice = Math.min(60, Math.max(20, +c.dieselPrice || 32)); G.roundDurationSec = +c.roundDurationSec || 90; G.maxRounds = +c.maxRounds || 3; push(); });
  s.on('host:start', ({ testMode }) => {
    const n = G.players.filter(p => p.connected).length;
    if (n < (testMode ? 1 : G.minPlayers)) return s.emit('toast', `ต้องมีผู้เล่นอย่างน้อย ${testMode ? 1 : G.minPlayers} คน`);
    startRound(); });
  s.on('host:kick', id => { G.players = G.players.filter(p => p.id !== id); push(); });
  s.on('host:closePlanning', closePlanning);
  s.on('host:showLeaderboard', () => { if (G.phase === 'RACE') { G.phase = 'LEADERBOARD'; push(); } });
  s.on('host:nextRound', () => { if (G.phase !== 'LEADERBOARD') return; if (G.round >= G.maxRounds) { G.phase = 'FINAL'; push(); } else startRound(); });
  s.on('host:reset', reset);
});
app.get('/api/export-csv', (q, r) => {
  const rows = [['อันดับ','ผู้เล่น','คะแนนรวม']].concat([...G.players].sort((a, b) => b.totalScore - a.totalScore).map((p, i) => [i + 1, p.name, p.totalScore]));
  r.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename=results.csv' });
  r.send('\ufeff' + rows.map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));
});
srv.listen(PORT, () => console.log(`Host: http://localhost:${PORT}\nPlayers: ${G.joinUrl}`));
