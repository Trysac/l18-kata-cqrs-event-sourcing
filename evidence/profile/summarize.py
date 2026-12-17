import json,sys,collections
tag,sd=sys.argv[1],sys.argv[2]
L=json.load(open(f"{sd}/{tag}.lane.json"))
for k,v in L['lanes'].items(): print('lane',k,v['n'],'avg wait %.1f ms'%(v['waitMs']/v['n']),'avg hold %.2f ms'%(v['holdMs']/v['n']),'hold total %.1f s'%(v['holdMs']/1000))
for k,v in L['store'].items(): print('store',k,v['n'],'avg %.2f ms'%(v['ms']/v['n']),'total %.1f s'%(v['ms']/1000))
print('waitFor',L['waitFor']['n'],'avg %.2f ms'%(L['waitFor']['ms']/max(1,L['waitFor']['n'])))
print('elu',[e['elu'] for e in L['elu']], 'window s', 5*len(L['elu']))
r=json.load(open(f'reports/profile/{tag}.load.json'))
print('rps',r['k6']['rps'],'err',r['k6']['errorRate'],'vote',{k:round(v,1) for k,v in r['commandLatencyMs'].items() if isinstance(v,float)},'lb p95',round(r['leaderboardReadLatencyMs']['p95'],1),'lag',r['leaderboardLiveLagMs']['p95'],r['leaderboardLiveLagMs']['samples'])
p=json.load(open(f"{sd}/{tag}.cpuprofile"))
nodes={n['id']:n for n in p['nodes']}
dt=collections.Counter()
for sid,d in zip(p['samples'],p['timeDeltas']): dt[sid]+=d
tot=sum(dt.values()); self=collections.Counter()
for i,t in dt.items():
    cf=nodes[i]['callFrame']; self[f"{cf['functionName'] or '(anon)'} {cf['url'].split('/')[-1]}:{cf['lineNumber']}"]+=t
print('cpu', ', '.join('%.1f%% %s'%(100*v/tot,k) for k,v in self.most_common(5)))
