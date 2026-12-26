'use strict';
const $ = id => document.getElementById(id);
const labels = {READ_ACCESS_VERIFIED_HEADERS_ONLY:'읽기 접근 확인',GAME_NOT_RUNNING:'게임 미실행',MULTIPLE_GAMES:'게임 실행 중복',MODULES_NOT_READY:'게임 로딩 확인 필요',UNSUPPORTED_BUILD:'미검증 빌드',ACCESS_DENIED:'읽기 권한 확인 필요',SESSION_CHANGED:'게임 실행 변경',READ_FAILED:'읽기 확인 실패'};
const time = value => new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
const krwPerGbp=1837.825; // the game's own rate, measured 2026-12-26 from three amounts
let transferData=null;let latestRoster=null;let busy=false,viewGeneration=0,selectedProfileId=null,playersInView=[],seasonArchives=[],selectedSquad='first';
const seasonLabels={passes_attempted:'패스 시도',passes_completed:'패스 성공',tackles_attempted:'태클 시도',tackles_completed:'태클 성공',headers_attempted:'헤더 시도',headers_won:'헤더 성공',dribbles:'드리블',fouls_made:'파울',fouls_against:'당한 파울',shots:'슈팅',shots_on_target:'유효 슈팅',distance_km_x10:'이동 거리 (km)',key_passes:'키 패스',interceptions:'인터셉트',clear_cut_chances_created:'결정적 기회 창출',blocks:'블록',possession_lost:'볼 상실',possession_won:'볼 획득',xg_x100:'기대 득점',xa_x100:'기대 도움',clearances:'클리어링',sprints:'스프린트',progressive_passes:'전진 패스',pressures_attempted:'압박 시도',pressures_completed:'압박 성공',crosses_attempted:'크로스 시도',crosses_completed:'크로스 성공'};
const keeperLabels={penalties_faced:'상대 페널티',penalties_saved:'페널티 선방',saves_held:'캐칭 선방',saves_parried:'펀칭 선방',saves_tipped:'넘겨낸 선방',minutes_since_last_conceded:'최근 실점 후 경과',xg_prevented_signed_x100:'막아낸 기대 득점',goals_conceded_gk:'실점',clean_sheets_gk:'클린 시트'};
function showSeason(){
  const archive=seasonArchives.find(x=>x.season===$('season-select').value),player=archive?.roster?.players?.find(x=>x.personUid===$('season-player').value);
  const row=player?.seasonStats?.personUid===player?.personUid?player?.seasonStats?.scopes?.find(s=>s.scope===$('season-scope').value):null;
  $('season-fields').replaceChildren();
  const scopeNote={domestic_cups:' · FA컵·카라바오컵 등을 합친 값이며 대회별로 나뉘지 않습니다',continental:' · 해당 시즌 대륙 대회를 합친 값입니다',season_total:' · 리그+국내 컵+대륙 대회, 친선·기념 제외'}[$('season-scope').value]||'';
  $('season-message').textContent=!archive?'수집된 시즌 통계가 없습니다.':!row?'이 수집본에는 이 범위 원본이 없어 미확인입니다. 선수단을 다시 수집하면 표시됩니다.':row.state!=='OBSERVED'?'게임에 이 범위 기록이 없어 미확인입니다(출전이 없을 수 있으며 0으로 표시하지 않습니다).':`${player.name} · 게임 날짜 ${archive.roster.gameDate} · 시즌은 6월 15일 경계 추정${scopeNote}${selectedSquad==='first'?'':' · 유소년 대회 집계 여부 확인 중'}`;
  if(!row||row.state!=='OBSERVED')return;
  const rating=row.ratedApps>0&&row.ratingSumRaw>0?(row.ratingSumRaw/row.ratedApps/10).toFixed(2):'—';
  const fields=[['출전',row.starts+row.substituteApps],['선발',row.starts],['교체',row.substituteApps],['출전 시간',row.minutes],['평균 평점',rating],['골',row.goals],['도움',row.assists],['최우수 선수',row.playerOfMatch]];
  const keeper=Object.hasOwn(row.counters||{},'saves_held');
  for(const [key,label] of Object.entries(keeper?keeperLabels:seasonLabels)){const raw=row.counters?.[key];fields.push([label,raw==null?'—':key==='xg_prevented_signed_x100'?((raw>=32768?raw-65536:raw)/100).toFixed(2):raw===65535?'—':key.endsWith('_x10')?(raw/10).toFixed(1):key.endsWith('_x100')?(raw/100).toFixed(2):raw]);}
  for(const [label,value] of fields){const item=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=String(value);item.append(dt);item.append(dd);$('season-fields').append(item);}
}
function chooseSeason(){const a=seasonArchives.find(x=>x.season===$('season-select').value);$('season-player').replaceChildren();for(const p of a?.roster?.players||[]){const o=document.createElement('option');o.value=p.personUid;o.textContent=p.name;$('season-player').append(o);}$('season-player').value=a?.roster?.players?.[0]?.personUid||'';$('season-player').disabled=!a?.roster?.players?.length;showSeason();}
async function loadSeasons(id,generation){seasonArchives=[];fillRosterSeasons();$('season-select').replaceChildren();$('season-select').disabled=true;chooseSeason();if(!id)return;
  const squad=selectedSquad;const route='/api/rosters/'+encodeURIComponent(id)+(squad==='first'?'/seasons':'/youth/'+squad+'/seasons');
  try{const rows=await request(route);if(generation!==viewGeneration||id!==selectedProfileId||squad!==selectedSquad)return;seasonArchives=rows;
    for(const x of rows){const o=document.createElement('option');o.value=x.season;o.textContent=x.season+' (추정)';$('season-select').append(o);}
    $('season-select').value=rows[0]?.season||'';$('season-select').disabled=!rows.length;chooseSeason();fillRosterSeasons();
  }catch(e){if(generation===viewGeneration)$('season-message').textContent='시즌 통계를 불러오지 못했습니다: '+e.message;}}
$('season-select').addEventListener('change',()=>{chooseSeason();showFresh();});$('season-scope').addEventListener('change',showSeason);$('season-player').addEventListener('change',showSeason);
async function request(url,options){const response=await fetch(url,options),body=await response.json();if(!response.ok){const error=new Error(body.error||body.message||'자료를 불러오지 못했습니다.');error.absent=body.absent===true;throw error;}return body;}
function notice(message,kind=''){$('message').textContent=message;$('message').className='notice '+kind;}
function archiveNotice(message,kind=''){$('archive-notice').textContent=message;$('archive-notice').className=kind?'notice '+kind:'muted';}
function controls(value){busy=value;exportControls();$('league-comp').disabled=value||!leagueChoices().length;for(const id of ['probe','collect-all','roster','reload','squad-first','squad-u21','squad-u18','squad-u19','squad-b','fixtures','tactics','matches','transfers','club-collect'])$(id).disabled=value;$('transfer-season').disabled=value||!transferData?.items?.length;for(const id of ['fixture-season','fixture-comp'])$(id).disabled=value||!fixtureData;$('tactic-select').disabled=value||!tacticData;$('match-select').disabled=value||!matchList.length;$('match-season').disabled=value||!matchList.length;$('file-select').disabled=value||!selectedProfileId;$('player-select').disabled=value||!playersInView.length;}
let exportBusy=false,exportReadyProfile=null;
function exportControls(){for(const id of ['gpt-season','gpt-full','gpt-light'])$(id).disabled=busy||exportBusy||!selectedProfileId||exportReadyProfile!==selectedProfileId;}
async function loadExportOptions(id,generation){
  exportReadyProfile=null;exportControls();$('gpt-season').replaceChildren();
  if(!id)return;
  try{
    const result=await request('/api/gpt/'+encodeURIComponent(id)+'/options');
    if(generation!==viewGeneration||id!==selectedProfileId)return;
    if(result.profileId!==id||!Array.isArray(result.seasons))throw new Error('내보내기 파일 정보를 확인하지 못했습니다.');
    for(const season of ['all',...result.seasons]){const option=document.createElement('option');option.value=season;option.textContent=season==='all'?'전체 시즌':season;$('gpt-season').append(option);}
    $('gpt-season').value='all';exportReadyProfile=id;exportControls();
  }catch(error){if(generation===viewGeneration&&id===selectedProfileId){$('gpt-message').textContent=error.message;exportControls();}}
}
async function downloadGpt(mode){
  if(busy||exportBusy||exportReadyProfile!==selectedProfileId||!selectedProfileId)return;
  const id=selectedProfileId,season=$('gpt-season').value;exportBusy=true;exportControls();
  $('gpt-message').textContent=mode==='full'?'전체 ZIP을 만드는 중입니다…':'경량 JSON을 만드는 중입니다…';
  try{
    const response=await fetch('/api/gpt/'+encodeURIComponent(id)+'/'+mode+'?season='+encodeURIComponent(season));
    if(!response.ok){let body={};try{body=await response.json();}catch{}throw new Error(body.error||'내보내기에 실패했습니다. 다시 시도해 주세요.');}
    const blob=await response.blob();
    if(id!==selectedProfileId){$('gpt-message').textContent='선택 파일이 바뀌어 이전 파일의 다운로드를 취소했습니다.';return;}
    const disposition=response.headers.get('Content-Disposition')||'';
    const expected=mode==='full'?'zip':'json',parsed=/filename="?([A-Za-z0-9._-]+)"?(?:;|$)/i.exec(disposition);
    const filename=parsed&&parsed[1].endsWith('.'+expected)?parsed[1]:'fm27-gpt-'+mode+'.'+expected;
    const url=URL.createObjectURL(blob),anchor=document.createElement('a');
    try{anchor.href=url;anchor.download=filename;document.body.append(anchor);anchor.click();}
    finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    $('gpt-message').textContent='다운로드를 시작했습니다: '+filename+' · 브라우저 다운로드 목록을 확인하세요.';
  }catch(error){$('gpt-message').textContent=error.message;}
  finally{exportBusy=false;exportControls();}
}
$('gpt-full').addEventListener('click',()=>downloadGpt('full'));
$('gpt-light').addEventListener('click',()=>downloadGpt('light'));
function effectiveContract(player){
  const loan=player?.loan;
  if(loan)return loan.status==='COMPLETE'&&loan.personUid===player.personUid&&loan.ownTeamReferenceMatched
    &&loan.personReferenceMatched&&loan.parentPersonReferenceMatched&&loan.playingTeamReferenceMatched
    &&loan.loanTeamUid===loan.ownTeamUid&&loan.ownTeamUid===player.contract?.ownTeamUid
    &&loan.parentTeamUid===player.contract?.sourceTeamUid&&!player.contract?.ownTeamReferenceMatched?loan:null;
  return player?.contract;
}
function outgoingLoan(player){const l=player?.outgoingLoan;return l&&l.personUid===player.personUid&&l.ownTeamUid===player.contract?.ownTeamUid&&player.contract?.ownTeamReferenceMatched&&l.loanTeamUid&&l.loanTeamUid!==l.ownTeamUid&&l.personReferenceMatched&&l.parentPersonReferenceMatched&&l.playingTeamReferenceMatched?l:null;}
// 0.41.0: loan clauses (incoming loans must be the verified loan contract) and an agreed future transfer.
function loanTerms(player){const t=player?.loanTerms;return t&&t.personUid===player.personUid&&(t.direction==='INCOMING'?!!(player.loan&&effectiveContract(player)):t.direction==='OUTGOING'&&!!outgoingLoan(player))?t:null;}
function futureTransfer(player){const f=player?.futureTransfer;return f&&f.personUid===player.personUid&&f.teamUid?f:null;}
function loanBadge(player){return outgoingLoan(player)||(player?.loan&&effectiveContract(player))?' [임대]':'';}
function contractKind(player){const out=outgoingLoan(player);return out?`임대 보냄${out.clubName?' · '+out.clubName:''}`:player?.loan?(effectiveContract(player)?'임대영입':'임대 계약 확인 필요'):player?.contract?.ownTeamReferenceMatched?'구단 계약':'미확인';}
function wageText(player,original=false){
  const c=effectiveContract(player);
  if(!c?.ownTeamReferenceMatched||c.currency!=='GBP'||c.period!=='WEEK'||!Number.isInteger(c.weeklyWageGbp)||c.weeklyWageGbp<0||c.weeklyWageGbp>=4294967295)return '—';
  if(original)return '£'+c.weeklyWageGbp.toLocaleString('ko-KR')+' / 주';
  const man=Math.floor(c.weeklyWageGbp*krwPerGbp/10000),eok=Math.floor(man/10000),rest=man%10000,parts=[];
  if(eok)parts.push(eok.toLocaleString('ko-KR')+'억');if(rest)parts.push(rest.toLocaleString('ko-KR')+'만');
  return (parts.length?parts.join(' '):'0')+'원 / 주';
}
function krw(amount){
  const man=Math.floor(amount*krwPerGbp/10000),eok=Math.floor(man/10000),rest=man%10000,parts=[];
  if(eok)parts.push(eok.toLocaleString('ko-KR')+'억');if(rest)parts.push(rest.toLocaleString('ko-KR')+'만');
  return (parts.length?parts.join(' '):'0')+'원';
}
function profileOf(player){const p=player?.profile;return p?.personUid===player?.personUid&&p?.ownTeamUid===player?.contract?.ownTeamUid?p:null;}
function valueText(player,original=false){const p=profileOf(player),v=p?.marketValueGbp;
  return p?.currency==='GBP'&&p.valueKind==='NATIVE_SINGLE_ESTIMATE'&&p.marketValueMode===0&&p.hasPlayingTeam
    &&Number.isInteger(v)&&v>0&&v<4294967295?(original?'£'+v.toLocaleString('ko-KR'):krw(v)):'—';}
function statusText(player){
  const p=profileOf(player);if(!p||!p.contractPersonReferenceMatched)return '—';
  const c=effectiveContract(player);
  if(p.playingTimeSource==='OWN_TEAM_CONTRACT'&&(player.loan||!player.contract?.ownTeamReferenceMatched)
    ||p.playingTimeSource==='INCOMING_LOAN'&&(!player.loan||!c)||!['OWN_TEAM_CONTRACT','INCOMING_LOAN'].includes(p.playingTimeSource))return '—';
  return p.agreedPlayingTime||(p.agreedPlayingTimeRaw==null?'—':`미확인 (${p.agreedPlayingTimeRaw})`);
}
function injuryText(player){const i=player?.injury;if(!i||i.personUid!==player.personUid)return '미확인';if(i.status==='NONE'&&i.records?.length===0)return '부상 없음';if(i.status==='INJURED'&&i.records?.length)return i.records.map(r=>r.name||'부상명 미확인').join(' · ');return '미확인';}
function returnText(player){const i=player?.injury;if(!i||i.personUid!==player.personUid||i.status!=='INJURED')return '—';return i.records.map(r=>r.expectedReturnDate||'미확인').join(' · ');}
const abilityGroups={mental:new Set(['offTheBall','vision','anticipation','decisions','positioning','flair','teamwork','workRate','leadership','bravery','aggression','determination','composure','concentration']),physical:new Set(['acceleration','strength','stamina','pace','jumpingReach','balance','agility','naturalFitness']),goalkeeper:new Set(['handling','aerialReach','commandOfArea','communication','kicking','throwing','oneOnOnes','reflexes','eccentricity','rushingOut','punchingTendency'])};
// 0.53.0: CA/PA, hidden attributes and personality; captures before that have none.
const hiddenLabels={consistency:'일관성',importantMatches:'중요 경기',versatility:'다재다능',injuryProneness:'부상 빈도 ↓',dirtiness:'더티 플레이 ↓',adaptability:'적응력',ambition:'야망',loyalty:'충성심',pressure:'부담감 극복',professionalism:'프로 의식',sportsmanship:'스포츠맨십',temperament:'기질',controversy:'논쟁 ↓'};
function hiddenOf(player){return player?.hidden?.personUid===player?.personUid?player?.hidden||null:null;}
function abilityText(player,key){return String(hiddenOf(player)?.[key]??'—');}
function renderHidden(player){
  const hidden=hiddenOf(player);$('hidden-fields').replaceChildren();
  $('hidden-message').textContent=!player?'':!hidden?'이 수집본의 CA·PA·히든 능력치는 미수집입니다. 선수단을 다시 수집하면 표시됩니다.':'CA·PA 1–200 · 히든 능력치·성격 1–20 (↓ 낮을수록 좋음)'+(hidden.personality?'':' · 성격 미수집');
  if(!hidden)return;
  for(const [name,number] of [['CA · 현재 능력',hidden.currentAbility],['PA · 잠재력',hidden.potentialAbility],...[...hidden.attributes,...(hidden.personality||[])].map(a=>[hiddenLabels[a.key]||a.key,a.value])]){
    const item=document.createElement('div'),label=document.createElement('dt'),value=document.createElement('dd');label.textContent=name;value.textContent=number==null?'—':String(number);item.append(label);item.append(value);$('hidden-fields').append(item);}
}
function renderDetails(player){
  renderHidden(player);
  for(const id of ['detail-fields','mental-fields','physical-fields','goalkeeper-fields','player-info-fields','preferred-moves'])$(id).replaceChildren();
  $('player-dialog-title').textContent=player?player.name+loanBadge(player):'선수 상세';
  $('position-fields').replaceChildren();
  const detail=player?.details;
  $('detail-message').textContent=!player?'파일의 선수를 선택해 주세요.':!detail?'이 수집본에는 상세 정보가 없습니다. 이전 기록은 그대로 보관되어 있습니다.':`${player.name} · 신장 ${detail.heightCm==null?'—':detail.heightCm+' cm'} · 능력치 ${detail.attributes.filter(a=>a.value!=null).length}/47개`;
  for(const a of detail?.attributes||[]){const item=document.createElement('div'),label=document.createElement('dt'),value=document.createElement('dd');label.textContent=a.label;value.textContent=a.value==null?'—':String(a.value);if(a.value>=15)value.className='high';item.append(label);item.append(value);const group=abilityGroups.mental.has(a.key)?'mental-fields':abilityGroups.physical.has(a.key)?'physical-fields':abilityGroups.goalkeeper.has(a.key)?'goalkeeper-fields':'detail-fields';$(group).append(item);}
  const contract=effectiveContract(player),positions=player?.positions;
  const profile=profileOf(player);
  $('injury-summary').textContent=player?`부상: ${injuryText(player)} · 예상 복귀일: ${returnText(player)}`:'';
  $('profile-summary').textContent=!player?'':!profile?'이 수집본의 국적·선수단 지위·몸값 예상치는 미수집입니다.':
    `국적 ${profile.nationalityName||'—'} · 선수단 지위 ${statusText(player)} · 몸값 예상치 ${valueText(player)} · 원본 ${valueText(player,true)}`;
  $('contract-summary').textContent=!player?'':player.loan?(contract?`임대영입 · 임대계약 주급 ${wageText(player)} · 원본 ${wageText(player,true)} · 임대 기간 ${contract.startsOn} ~ ${contract.expiresOn}`:'임대 계약 참조를 확인하지 못해 주급·종료일을 표시하지 않습니다.'):!contract?'이 수집본의 계약은 미수집입니다.':contract.status==='OWNERSHIP_UNVERIFIED'?'현재 팀의 계약 소속을 확인하지 못해 주급·만료일을 표시하지 않습니다.':`${outgoingLoan(player)?contractKind(player)+' · ':''}주급 ${wageText(player)} · 원본 ${wageText(player,true)} · 계약 만료 ${contract.expiresOn||'—'}`;
  if(player?.search)playerSearchInfo(player);
  else if(player){const out=outgoingLoan(player),incoming=player.loan&&effectiveContract(player),injury=player.injury?.personUid===player.personUid?player.injury:null;
    const pref=player.preferences?.personUid===player.personUid?player.preferences:null,l=pref?.leftFoot,r=pref?.rightFoot;
    const foot=l!=null&&r!=null?(l===r?'양발 (동일)':l>r?'왼발':'오른발'):'미수집';
    for(const text of (pref?pref.traits?.length?pref.traits:['없음']:['미수집'])){const item=document.createElement('li');item.textContent=text;$('preferred-moves').append(item);}
    const fields=[['국적',profile?.nationalityName||'미확인'],['나이',profile?.birthDate?ageText(player,true):'미수집'],['컨디션',profile?.condition==null?'미수집':profile.condition+'%'],['경기력',profile?.sharpness==null?'미수집':profile.sharpness+'%'],['피로도',profile?.fatigue==null?'미수집':String(profile.fatigue)],['신장',detail?.heightCm==null?'미확인':`${detail.heightCm} cm`],['선수단 지위',statusText(player)],['임대 상태',out||incoming?'임대 중':pref?.loanState==='NONE'?'해당 없음':'미확인'],['임대 방향',out?'임대 보냄':incoming?'임대 영입':'—'],['임대 구단',out?.clubName||'—'],['임대 기간',out?.startsOn||out?.expiresOn?`${out.startsOn||'—'} ~ ${out.expiresOn||'—'}`:'—'],['주발',foot],['부상',injury?.status==='NONE'?'현재 부상 없음':injury?.status==='INJURED'?'부상 중':'미확인'],['부상명',injury?.status==='NONE'?'해당 없음':injuryText(player)],['복귀 예상',injury?.status==='NONE'?'해당 없음':returnText(player)],['몸값 예상치',valueText(player)],['급료',wageText(player)],['계약 만료일',contract?.ownTeamReferenceMatched?contract.expiresOn||'—':'—'],['발 능력 (1–20)',pref?`왼발 ${l??'—'} / 오른발 ${r??'—'}`:'미수집']];
    const terms=loanTerms(player),future=futureTransfer(player);
    if(terms)fields.splice(8,0,['완전 이적 조항',terms.optionFeeGbp==null?'없음':`${krw(terms.optionFeeGbp)}${terms.optionAppearances!=null?` · ${terms.optionAppearances}경기 출전 후 (현재 ${terms.appearances}경기)`:''}`],
      ['월 임대료',terms.monthlyFeePlayingGbp==null&&terms.monthlyFeeNotPlayingGbp==null?'없음':`출전 시 ${terms.monthlyFeePlayingGbp==null?'—':krw(terms.monthlyFeePlayingGbp)} / 미출전 시 ${terms.monthlyFeeNotPlayingGbp==null?'—':krw(terms.monthlyFeeNotPlayingGbp)}`]);
    if(future)fields.splice(terms?10:8,0,['이적 예정',`${future.startsOn||'날짜 미확인'} ${future.clubName||'구단 미확인'} 합류`],['이적 후 계약',`주급 ${future.weeklyWageGbp==null?'—':krw(future.weeklyWageGbp)+' / 주'} · 만료 ${future.expiresOn||'—'}`]);
    for(const [name,text] of fields){const item=document.createElement('div'),label=document.createElement('dt'),value=document.createElement('dd');label.textContent=name;value.textContent=text;item.append(label);item.append(value);$('player-info-fields').append(item);}}
  $('position-message').textContent=positions?'포지션 숙련도 · 1–20':'이 수집본의 포지션 숙련도는 미수집입니다.';
  for(const p of positions?.values||[]){const item=document.createElement('div'),label=document.createElement('dt'),value=document.createElement('dd');label.textContent=p.key+' · '+p.label;value.textContent=p.value==null?'—':String(p.value);item.append(label);item.append(value);$('position-fields').append(item);}
}
// 0.28.8: age at the capture's game date from the stored birth date (PERSON +0x88); older captures have none.
let rosterGameDate=null;
function ageText(player,withDate){const b=profileOf(player)?.birthDate;if(!b)return '—';if(!rosterGameDate)return withDate?b:'—';
  const [by,bm,bd]=b.split('-').map(Number),[gy,gm,gd]=rosterGameDate.split('-').map(Number);const age=gy-by-((gm<bm||gm===bm&&gd<bd)?1:0);
  return withDate?`${age}세 (${b})`:String(age);}
function renderRoster(stored){
  const report=stored?.roster,accepted=report?.status==='OWN_FIRST_TEAM_PREVIEW';
  rosterGameDate=accepted&&/^\d{4}-\d{2}-\d{2}$/.test(report.gameDate||'')?report.gameDate:null;
  $('roster-message').textContent=accepted?`${stored.profile.fileName} · 저장된 ${squadLabel(selectedSquad)} ${report.players.length}명${report.excludedTemporaryPlayers>0?` · 임시 선수 ${report.excludedTemporaryPlayers}명 제외`:''}`:'파일별로 저장한 명단이 아직 없거나 조회 중입니다.';
  if(accepted&&stored.seasonView)$('roster-message').textContent+=` · ${stored.seasonView} 시즌 마지막 수집본(게임 날짜 ${report.gameDate||'—'}, 6월 15일 경계 추정)`;
  $('roster-message').className='notice '+(accepted?'success':'');
  for(const [id,value] of [['save-label',report?.saveLabel],['manager',report?.managerName],['club',report?.clubName],['roster-count',accepted?`${report.players.length}명`:null],['native-save-path',report?.nativeSaveFilePath]])$(id).textContent=accepted&&value?value:'—';
  $('native-path-status').textContent=accepted?'수집 당시 메모리 경로·파일 존재 여부 대조 완료 · 현재 게임 연결 상태를 뜻하지 않습니다.':'저장된 파일의 자료를 표시합니다.';
  $('roster-time').textContent=accepted?`수집 시각: ${time(report.capturedAtUtc)} · ${selectedSquad==='first'?`1군 수집본 ${stored.profile.captureCount}개`:'이전 수집본도 보관합니다.'}`:'이전 수집본은 갱신 후에도 보관합니다.';
  $('roster-rows').replaceChildren();playersInView=accepted?report.players:[];
  $('player-select').replaceChildren();
  for(const player of playersInView){
    const option=document.createElement('option');option.value=player.personUid;option.textContent=player.name+loanBadge(player);$('player-select').append(option);
    const tr=document.createElement('tr');tr.className='clickable';tr.tabIndex=0;tr.title='클릭하면 선수 상세 창이 열립니다';tr.addEventListener('click',()=>openPlayer(player.personUid));tr.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')openPlayer(player.personUid);});
    for(const value of [player.name+loanBadge(player),player.personUid,player.positions?.proficientPositions?.join(' · ')||'—',ageText(player),abilityText(player,'currentAbility'),abilityText(player,'potentialAbility'),profileOf(player)?.condition==null?'—':profileOf(player).condition+'%',profileOf(player)?.sharpness==null?'—':profileOf(player).sharpness+'%',profileOf(player)?.fatigue==null?'—':String(profileOf(player).fatigue),player.details?.heightCm==null?'—':`${player.details.heightCm} cm`,wageText(player),effectiveContract(player)?.expiresOn||'—',player.details?`${player.details.attributes.filter(a=>a.value!=null).length}/47`:'미수집',contractKind(player),profileOf(player)?.nationalityName||'—',statusText(player),valueText(player),injuryText(player),returnText(player),'PERSON 슬롯·가상 기반 일치']){const td=document.createElement('td');td.textContent=value;tr.append(td);}$('roster-rows').append(tr);
  }
  $('player-select').value=playersInView[0]?.personUid||'';$('player-select').disabled=busy||!playersInView.length;renderDetails(playersInView[0]);
}
async function loadSelected(id,generation){
  latestRoster=null;renderRoster(null);
  loadExportOptions(id,generation);
  loadSeasons(id,generation);
  loadFixtures(id,generation);
  loadTactics(id,generation);
  loadMatches(id,generation);loadMissing(id,generation);
  loadTransfers(id,generation);
  loadClub(id,generation);
  loadAuto();
  if(!$('panel-players').hidden&&playersLoaded!==id)playersLoad();
  if(!$('panel-analysis').hidden)loadAnalysis();
  if(!id)return;
  const squad=selectedSquad;
  try{
    let saved=await request('/api/rosters/'+encodeURIComponent(id));
    if(generation!==viewGeneration||id!==selectedProfileId||squad!==selectedSquad)return;
    if(saved.profile.id!==id)throw new Error('선택한 파일과 조회 결과가 다릅니다. 다시 선택해 주세요.');
    if(squad!=='first'){
      const youth=await request('/api/rosters/'+encodeURIComponent(id)+'/youth/'+squad);
      if(generation!==viewGeneration||id!==selectedProfileId||squad!==selectedSquad)return;
      if(youth.profileId!==id||youth.roster.squadKind!==squad)throw new Error('선수단 범위가 다릅니다.');
      saved={...saved,roster:youth.roster};
    }
    latestRoster=saved;renderRosterSeason();
  }catch(error){if(generation!==viewGeneration||id!==selectedProfileId)return;renderRoster(null);archiveNotice(error.message,'error');}
}
async function reload(preferredId=null){
  const generation=++viewGeneration;
  const status=await request('/api/status');
  if(generation!==viewGeneration)return;
  $('root').textContent=status.gameRoot;
  const last=status.reports[0];
  $('checked').textContent=last?time(last.completedAtUtc):'확인 전';$('build').textContent=last?.build||'—';$('modules').textContent=last?`${last.modules.length}개 / ${last.bytesRead} B`:'—';
  notice(last?`마지막 확인 결과: ${last.message}`:'FM27을 실행한 뒤 연결 확인 또는 1군 수집을 눌러 주세요.',last?(last.status==='READ_ACCESS_VERIFIED_HEADERS_ONLY'?'success':'error'):'');
  $('history').replaceChildren();
  for(const report of status.reports){const tr=document.createElement('tr');[time(report.completedAtUtc),labels[report.status]||'확인 실패',report.build||'—',`${report.bytesRead} B`].forEach((value,i)=>{const td=document.createElement('td');td.textContent=value;if(i===1)td.className=report.status==='READ_ACCESS_VERIFIED_HEADERS_ONLY'?'ok':'failed';tr.append(td);});$('history').append(tr);}
  const profiles=status.fileRosterProfiles||[];
  const desired=preferredId||selectedProfileId;
  selectedProfileId=profiles.some(p=>p.id===desired)?desired:(profiles[0]?.id||null);
  $('file-select').replaceChildren();
  if(!profiles.length){const option=document.createElement('option');option.value='';option.textContent='아직 저장한 명단이 없습니다';$('file-select').append(option);}
  for(const p of profiles){const option=document.createElement('option');option.value=p.id;option.textContent=`${p.fileName} · ${p.clubName} · ${p.playerCount}명`;option.title=p.filePath;$('file-select').append(option);}
  $('file-select').value=selectedProfileId||'';$('file-select').disabled=busy||!selectedProfileId;
  await loadSelected(selectedProfileId,generation);
}
$('file-select').addEventListener('change',()=>{selectedProfileId=$('file-select').value||null;liveChoice=liveSeason='';liveScKey=null;anChoice=anSeason='';trRows=null;trSeq++;if(trOn)loadTrend();if(liveTimer)loadLive();archiveNotice('선택한 파일의 저장 자료를 조회합니다. 게임을 다시 읽지 않습니다.');loadSelected(selectedProfileId,++viewGeneration);if(!$('panel-ai').hidden)aiLoadHistory();});
const squadKinds=['first','u21','u18','u19','b'];function squadLabel(kind){return kind==='first'?'1군':kind==='b'?'B팀':kind.toUpperCase();}
for(const kind of squadKinds)$('squad-'+kind).addEventListener('click',()=>{if(busy)return;selectedSquad=kind;for(const k of squadKinds)$('squad-'+k).className=k===kind?'secondary selected':'secondary';$('roster').textContent=`현재 파일의 ${squadLabel(kind)} 상세 수집·저장`;loadSelected(selectedProfileId,++viewGeneration);});
$('player-select').addEventListener('change',()=>renderDetails(playersInView.find(p=>p.personUid===$('player-select').value)));
$('reload').addEventListener('click',()=>{archiveNotice('저장 자료를 새로 불러옵니다. 게임을 다시 읽지 않습니다.');reload().catch(error=>{renderRoster(null);archiveNotice(error.message,'error');});});
// One click: connection check, then every existing validated collection in order.
// Later steps need the first-team file profile, so a first-team failure stops the run.
const collectSteps=[['연결 확인','/api/connection/probe','probe',true],['1군','/api/roster/collect','collect',true],['전술','/api/tactics/collect','collect',false],['U21','/api/roster/collect/u21','collect',false],['U18','/api/roster/collect/u18','collect',false],['U19','/api/roster/collect/u19','collect',false],['B팀','/api/roster/collect/b','collect',false],['경기 일정·순위표','/api/fixtures/collect','collect',false],['이적 기록','/api/transfers/collect','collect',false],['구단 정보','/api/clubs/collect','collect',false]];
$('collect-all').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;const results=[];let profileId=null;
  try{
    for(const [label,url,action,required] of collectSteps){
      notice(`게임 연결·전체 수집 중: ${label} (${results.length+1}/${collectSteps.length})`);
      try{const r=await request(url,{method:'POST',headers:{'X-FM27-Action':action}});
        if(url.endsWith('/probe')&&r.status!=='READ_ACCESS_VERIFIED_HEADERS_ONLY')throw new Error(r.message||'연결 확인 실패');
        if(r.profileId)profileId=r.profileId;results.push(`${label} ✓`);}
      catch(error){if(error.absent){results.push(`${label} 없음`);continue;}results.push(`${label} ✗ ${error.message}`);if(required){results.push('이후 단계는 실행하지 않았습니다.');break;}}
    }
    try{await reload(profileId);}catch{}
    const failed=results.some(x=>x.includes('✗'));notice('게임 연결·전체 수집 결과: '+results.join(' · '),failed?'error':'success');
  }finally{controls(false);}
});$('probe').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;notice('FM27 읽기 연결을 확인하고 있습니다.');
  try{await request('/api/connection/probe',{method:'POST',headers:{'X-FM27-Action':'probe'}});await reload();}catch(error){notice(error.message,'error');}finally{controls(false);}
});
$('roster').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;renderRoster(null);archiveNotice('현재 게임 파일과 선수단을 확인하고 수집·저장합니다.');
  try{const result=await request('/api/roster/collect'+(selectedSquad==='first'?'':'/'+selectedSquad),{method:'POST',headers:{'X-FM27-Action':'collect'}});await reload(result.profileId);archiveNotice(result.message,'success');}
  catch(error){try{await reload();}catch{renderRoster(null);}archiveNotice(error.message,'error');}
  finally{controls(false);}
});
let fixtureData=null;
const fixtureSeason=date=>{const y=+date.slice(0,4),m=+date.slice(5,7),d=+date.slice(8,10),s=(m>6||(m===6&&d>=15))?y:y-1;return `${s}-${String(s+1).slice(2)}`;};
const weekday=date=>new Date(date+'T00:00:00Z').toLocaleDateString('ko-KR',{timeZone:'UTC',weekday:'short'});
function fixtureOutcome(f){
  const s=f.score;if(f.status!=='played'||!s)return null;
  const h=s.homeAfterExtraTime??s.homeRegular,a=s.awayAfterExtraTime??s.awayRegular;
  let us=f.venue==='home'?h:a,them=f.venue==='home'?a:h;
  if(us===them&&s.homePenalties!=null){const pu=f.venue==='home'?s.homePenalties:s.awayPenalties,pt=f.venue==='home'?s.awayPenalties:s.homePenalties;if(pu!==pt)return pu>pt?'win':'loss';}
  return us>them?'win':us<them?'loss':'draw';
}
function fixtureScore(f){
  const s=f.score;if(!s)return '';
  const aet=s.homeAfterExtraTime!=null,h=aet?s.homeAfterExtraTime:s.homeRegular,a=aet?s.awayAfterExtraTime:s.awayRegular,extra=[];
  if(aet)extra.push(`연장 · 90분 ${s.homeRegular}-${s.awayRegular}`);if(s.homePenalties!=null)extra.push(`승부차기 ${s.homePenalties}-${s.awayPenalties}`);
  return `${h}-${a}`+(extra.length?` (${extra.join(', ')})`:'');
}
// 0.21 goal events: own goals first, then opponent; kind 0 = goal, 1/2 counted (type unverified), 3 not counted, 4/5 shoot-out.
function fixtureGoals(f){
  if(!f.goals)return f.status==='played'?'—':'';
  const own=f.venue,fmt=g=>`${g.scorerName||'미확인'} ${g.minute}'${g.kind===1||g.kind===2?` (코드 ${g.kind})`:''}${g.assistName?` ← ${g.assistName}`:''}`;
  const counted=g=>g.kind<=2,list=side=>f.goals.filter(g=>g.side===side&&counted(g)).map(fmt).join(', ');
  const us=list(own),them=list(own==='home'?'away':'home'),parts=[];
  if(us)parts.push(us);if(them)parts.push('상대: '+them);
  return parts.join(' · ')||'득점 없음';
}
function renderFixtures(){
  $('fixture-rows').replaceChildren();
  if(!fixtureData){$('fixture-message').textContent='저장된 경기 일정이 없습니다. 1군을 먼저 수집한 뒤 경기 일정을 수집해 주세요.';return;}
  const season=$('fixture-season').value,comp=$('fixture-comp').value,today=fixtureData.gameDate||'';
  const rows=fixtureData.schedule.fixtures.filter(f=>fixtureSeason(f.date)===season&&(!comp||f.competitionUid===comp));
  const next=fixtureData.schedule.fixtures.find(f=>f.status==='scheduled'&&f.date>=today);
  const played=rows.filter(f=>f.status==='played'),tally={win:0,draw:0,loss:0};for(const f of played)tally[fixtureOutcome(f)]++;
  $('fixture-message').textContent=`${season} 시즌 (추정) · ${rows.length}경기 · 완료 ${played.length} (${tally.win}승 ${tally.draw}무 ${tally.loss}패) · 수집 시각 ${time(fixtureData.capturedAtUtc)} · 게임 날짜 ${today||'—'}${fixtureData.staleFixtures?.length?` · 일정 변경으로 남은 이전 기록 ${fixtureData.staleFixtures.length}건 제외`:''}${fixtureData.fixturesFromEarlierCaptures?` · 이전 수집본에서 ${fixtureData.fixturesFromEarlierCaptures}경기 보충`:''}${fixtureData.resultsFromMatchRecords?` · 경기 기록에서 결과 ${fixtureData.resultsFromMatchRecords}경기 보충`:''}${fixtureData.fixturesFromMatchRecords?` · 일정에 없어 경기 기록으로 채운 ${fixtureData.fixturesFromMatchRecords}경기 (대회·시작 시간 미확인)`:''}`;
  for(const f of rows){
    const tr=document.createElement('tr'),o=fixtureOutcome(f);if(f===next)tr.className='next';
    const cells=[`${f.date} (${weekday(f.date)})`,f.kickoff||'—',f.opponentShortName||f.opponentName||'미확인',f.venue==='home'?'홈':'원정',o?{win:'승',draw:'무',loss:'패'}[o]:f===next?'다음 경기':'예정',fixtureScore(f),[f.competitionShortName||f.competitionName||'미확인',f.stageName,f.roundName].filter(Boolean).join(' '),fixtureGoals(f)];
    cells.forEach((v,i)=>{const td=document.createElement('td');td.textContent=v;if(i===4&&o)td.className=o;tr.append(td);});
    $('fixture-rows').append(tr);
  }
}
function leagueChoices(){
  const tables=fixtureData?.competitionStandings;
  if(tables?.length)return tables.map(x=>({key:x.table.competitionUid+':'+x.stageIndex,table:x.table,rows:x.standings,stageIndex:x.stageIndex}));
  const table=fixtureData?.schedule?.leagueTable;
  return table?[{key:'legacy',table,rows:fixtureData.standings}]:[];
}
function populateLeague(previous=''){
  const choices=leagueChoices();$('league-comp').replaceChildren();
  for(const x of choices){const o=document.createElement('option');o.value=x.key;
    const same=choices.filter(c=>c.table.competitionUid===x.table.competitionUid).length>1;
    o.textContent=(x.table.competitionShortName||x.table.competitionName||'대회')+(same?' · 단계 '+(x.stageIndex+1):'');$('league-comp').append(o);}
  const primary=fixtureData?.schedule?.leagueTable?.competitionUid;
  $('league-comp').value=choices.find(c=>c.key===previous)?.key||choices.find(c=>c.table.competitionUid===primary)?.key||choices[0]?.key||'';
  $('league-comp').disabled=busy||!choices.length;
}
function renderLeague(){
  $('league-rows').replaceChildren();
  const choices=leagueChoices(),selected=choices.find(c=>c.key===$('league-comp').value);
  const native=selected?.table,league=native||fixtureData?.schedule?.league,rows=selected?.rows||(!choices.length?fixtureData?.standings:null);
  if(choices.length&&!selected){$('league-message').textContent='대회를 선택해 주세요.';return;}
  if(native&&rows?.length){
    $('league-message').textContent=`${native.competitionShortName||native.competitionName||'리그'} · ${native.season} 시즌 (추정) · ${rows.length}팀 · 게임 순위표 그대로 · 수집 시각 ${time((fixtureData.standingsSource||fixtureData).capturedAtUtc)} · 게임 날짜 ${(fixtureData.standingsSource||fixtureData).gameDate||'—'}`+(fixtureData.standingsSource?' · 최근 일정 수집에는 순위표가 없어 이전 수집의 순위표를 표시합니다':'');
    for(const r of rows){const tr=document.createElement('tr');if(r.teamUid===fixtureData.schedule.teamUid)tr.className='own';
      [r.position,r.shortName||r.name||'미확인',r.played,r.won,r.drawn,r.lost,r.goalsFor,r.goalsAgainst,(r.goalDifference>0?'+':'')+r.goalDifference,r.points].forEach(v=>{const td=document.createElement('td');td.textContent=String(v);tr.append(td);});
      $('league-rows').append(tr);}
    return;
  }
  if(league&&!league.complete){const n=league.teams.length;$('league-message').textContent=`${league.competitionShortName||'리그'} ${league.season}: 수집 당시 게임 메모리에 리그 전체 일정이 없어 순위를 계산하지 않았습니다 (홈·원정 조합 ${league.uniquePairs}/${n*(n-1)}). 게임에서 리그 일정·순위 화면을 연 직후 다시 수집해 보세요.`;return;}
  if(!league||!rows?.length){$('league-message').textContent=fixtureData?'이 수집본에는 리그 결과가 없습니다. 경기 일정을 다시 수집하면 함께 저장됩니다.':'저장된 리그 결과가 없습니다.';return;}
  const ties=rows.some(r=>r.tieUnresolved);
  $('league-message').textContent=`${league.competitionShortName||league.competitionName||'리그'} · ${league.season} 시즌 (추정) · ${league.teams.length}팀 · 완료 ${league.results.length}경기 · 수집 시각 ${time(fixtureData.capturedAtUtc)}`+(ties?' · = 동률 순서 미확인':'');
  for(const r of rows){
    const tr=document.createElement('tr');if(r.teamUid===fixtureData.schedule.teamUid)tr.className='own';
    [(r.tieUnresolved?'=':'')+r.position,r.shortName||r.name||'미확인',r.played,r.won,r.drawn,r.lost,r.goalsFor,r.goalsAgainst,(r.goalDifference>0?'+':'')+r.goalDifference,r.points].forEach(v=>{const td=document.createElement('td');td.textContent=String(v);tr.append(td);});
    $('league-rows').append(tr);
  }
}
async function loadFixtures(id,generation){
  const previous=fixtureData?.profileId===id?$('league-comp').value:'';
  fixtureData=null;$('league-comp').replaceChildren();$('league-comp').disabled=true;$('league-rows').replaceChildren();$('league-message').textContent='저장된 리그 결과가 없습니다.';for(const s of ['fixture-season','fixture-comp']){$(s).replaceChildren();$(s).disabled=true;}renderFixtures();if(!id)return;
  try{const response=await fetch('/api/fixtures/'+encodeURIComponent(id)),body=await response.json();
    if(generation!==viewGeneration||id!==selectedProfileId)return;
    if(response.status===404)return;if(!response.ok)throw new Error(body.error||'경기 일정을 불러오지 못했습니다.');
    if(body.profileId!==id)throw new Error('선택한 파일과 경기 일정이 다릅니다.');
    fixtureData=body;const fixtures=body.schedule.fixtures;
    const seasons=[...new Set(fixtures.map(f=>fixtureSeason(f.date)))].sort().reverse();
    for(const s of seasons){const o=document.createElement('option');o.value=s;o.textContent=s+' (추정)';$('fixture-season').append(o);}
    $('fixture-season').value=body.gameDate?fixtureSeason(body.gameDate):seasons[0];if(!$('fixture-season').value)$('fixture-season').value=seasons[0];
    const all=document.createElement('option');all.value='';all.textContent='전체 대회';$('fixture-comp').append(all);
    const comps=new Map();for(const f of fixtures)comps.set(f.competitionUid,f.competitionShortName||f.competitionName||f.competitionUid);
    for(const [uid,name] of comps){if(!uid)continue;const o=document.createElement('option');o.value=uid;o.textContent=name;$('fixture-comp').append(o);}
    $('fixture-season').disabled=busy;$('fixture-comp').disabled=busy;populateLeague(previous);renderFixtures();renderLeague();
  }catch(e){if(generation===viewGeneration)$('fixture-message').textContent='경기 일정을 불러오지 못했습니다: '+e.message;}
}
$('fixture-season').addEventListener('change',renderFixtures);$('fixture-comp').addEventListener('change',renderFixtures);
$('league-comp').addEventListener('change',renderLeague);
$('fixtures').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;$('fixture-message').textContent='현재 게임 파일과 경기 기록 테이블을 확인하고 수집·저장합니다.';
  try{const result=await request('/api/fixtures/collect',{method:'POST',headers:{'X-FM27-Action':'collect'}});await reload(result.profileId);$('fixture-message').textContent=result.message+' · '+$('fixture-message').textContent;}
  catch(error){try{await reload();}catch{}$('fixture-message').textContent=error.message;}
  finally{controls(false);}
});// Menu tabs (no game reads) and player detail dialog.
let tacticData=null;
function showTacticView(kind){
  $('tactic-roles').hidden=kind!=='roles';$('tactic-instructions').hidden=kind!=='instructions';
  for(const k of ['roles','instructions'])$('tactic-view-'+k).className=k===kind?'secondary selected':'secondary';
}
$('tactic-view-roles').addEventListener('click',()=>showTacticView('roles'));
$('tactic-view-instructions').addEventListener('click',()=>showTacticView('instructions'));
function renderTacticInstructions(tactic){
  for(const id of ['instruction-ip-rows','instruction-oop-rows'])$(id).replaceChildren();
  const view=tacticData?.instructionViews?.find(v=>v.index===tactic?.index&&v.sourceRecordSha256&&v.sourceRecordSha256===tactic.rawSha256);
  if(!view){$('instruction-message').textContent='이 전술 수집본의 팀 지침 해석 자료가 없습니다.';return;}
  const items=view.items||[],known=items.filter(x=>x.status==='SCREEN_CORROBORATED_VALUE').length;
  $('instruction-message').textContent=`세부 항목 ${items.length}개 · 값 확인 ${known}개 · 미확인 ${items.length-known}개 · 해석 버전 ${view.decoderVersion}`;
  const text=x=>x?.status==='SCREEN_CORROBORATED_VALUE'&&x.value?x.value:`미확인${x?.rawCode?' · '+x.rawCode:''}`;
  for(const phase of ['IP','OOP']){
    const rows=items.filter(x=>x.phase===phase),rank={passingDirectness:0,tempo:1,attackingWidth:2,attackingTransition:3,creativeFreedom:4,timeWasting:5,setPieceApproach:6,workBallIntoBox:7,longShots:8,crossingStyle:9,dribbling:10,'supportingRuns.overlap':11,progressionFocus:12,passingStyle:13,buildUp:14,goalKicks:15,distributionSpeed:16,goalkeeperDistribution:17,lineOfEngagement:0,defensiveLine:1,defensiveLineBehaviour:2,triggerPress:3,defensiveTransition:4,tackling:5,preventShortGoalkeeperDistribution:6,pressingTrap:7,stopCrosses:8};
    for(const x of rows.filter(x=>x.key!=='supportingRuns.underlap').sort((a,b)=>(rank[a.key]??99)-(rank[b.key]??99))){
      let label=x.label,value=text(x);
      if(x.key==='supportingRuns.overlap'){
        label='공격 가담';const under=items.find(i=>i.key==='supportingRuns.underlap');
        // The game shows one card for the two raw parts; only combinations seen on game screens are merged
        // (balanced+balanced, left+left, balanced+bothFlanks 2026-11-19; overlap 02 'balanced' + underlap balanced 2026-12-06). Anything else shows both parts.
        const pairs={'balanced|balanced':'균형','left|left':'왼쪽','balanced|bothFlanks':'양쪽 측면'};
        const both=x.status==='SCREEN_CORROBORATED_VALUE'&&under?.status==='SCREEN_CORROBORATED_VALUE';
        value=both&&pairs[`${x.valueCode}|${under.valueCode}`]?pairs[`${x.valueCode}|${under.valueCode}`]:`오버랩 ${text(x)} · 언더랩 ${text(under)}`;
      }
      const tr=document.createElement('tr');for(const v of [label,value]){const td=document.createElement('td');td.textContent=v;tr.append(td);}$('instruction-'+phase.toLowerCase()+'-rows').append(tr);
    }
  }
}
// Seen on game screens or in applied in-match changes: 1, 4, 5, 6, 7. 2 and 3 stay unverified here.
function mentalityText(value){return {1:'극단적 수비형',4:'일반형',5:'지배형',6:'공격형',7:'극단적 공격형'}[value]||`미확인 (${value})`;}
function renderTactic(){
  for(const id of ['tactic-ip-rows','tactic-oop-rows'])$(id).replaceChildren();
  const data=tacticData?.tactics,t=data?.records?.find(x=>String(x.index)===$('tactic-select').value);
  $('tactic-summary').hidden=!t;$('tactic-raw').textContent='';renderTacticInstructions(t);if(!t)return;
  const active=t.index===data.selectedIndex;
  const roleView=tacticData?.roleViews?.find(v=>v.index===t.index&&v.decoderVersion>=2&&v.sourceRecordSha256===t.rawSha256);
  $('tactic-summary').textContent=`${t.index+1}번 · ${t.name}${active?' · 수집 당시 게임 선택 전술':''} · 성향 ${mentalityText(t.mentality)}`;
  const lineup=data.lineup,starters=new Map((lineup?.players||[]).filter(p=>p.kind==='starter').map(p=>[p.inPossessionSlot,p]));
  // record +0x79C: 11-byte IP->OOP slot table, checked against the game's screens in both an in-order and
  // a shuffled state. A table that is not a permutation of 0..10 stays unverified (marked *).
  const pairing=t.rawHex&&t.rawHex.length>=2*0x7A7?Array.from({length:11},(_,i)=>parseInt(t.rawHex.substr(2*(0x79C+i),2),16)):null;
  const pairingValid=!!pairing&&[...pairing].sort((a,b)=>a-b).every((v,i)=>v===i),identityPairing=pairingValid&&pairing.every((v,i)=>v===i);
  $('tactic-bench').replaceChildren();
  $('lineup-message').textContent=!lineup?'이 수집본에는 선수 배치가 없습니다. 전술을 다시 불러오면 함께 저장됩니다.':!active?'선수 배치는 게임에서 선택된 전술에만 표시합니다(명단은 팀 단위로 하나입니다).':lineup.players.length?`선발 ${starters.size}명 · 교체 ${lineup.players.length-starters.size}명`+(identityPairing?' · 공 미소유 시 선수는 전술의 자리 대응표(순번 그대로)를 따릅니다.':pairingValid?' · 공 미소유 시 선수는 전술의 자리 대응표를 따르며, 공 소유 때와 자리가 다른 선수가 있습니다.':' · * 이 전술의 공 미소유 시 자리 대응표를 해석하지 못해 선수 배치를 확인하지 못했습니다.'):'게임에 저장된 선발 명단이 없습니다.';
  if(active&&lineup)for(const p of lineup.players.filter(x=>x.kind==='sub')){const li=document.createElement('li');li.textContent=(p.name||'이름 미확인')+(p.inFirstTeamRoster?'':' (1군 명단 밖)');$('tactic-bench').append(li);}
  for(const [phase,key,id] of [['IP','inPossession','tactic-ip-rows'],['OOP','outOfPossession','tactic-oop-rows']]){
    const rank=s=>{const family=s.positionMask&65535,side=s.positionMask&3145728;const n={1:0,16:10,4:20,8:21,32:20,64:21,128:30,1024:40,256:50,512:52,2048:60,4096:62,8192:60,16384:70}[family]??90;return n+(side===2097152?0:side===1048576?2:1);};
    for(const s of [...t[key]].sort((a,b)=>rank(a)-rank(b)||a.index-b.index)){
      const interpreted=roleView?.[key]?.find(x=>x.index===s.index&&x.positionMask===s.positionMask&&x.roleRaw===s.roleRaw);
      const label=roleView?(interpreted?.status==='SCREEN_CORROBORATED_VALUE'?interpreted.role:null):s.role;
      const p=!active?null:starters.get(phase==='OOP'&&pairingValid?pairing.indexOf(s.index):s.index),who=p?(p.name||'이름 미확인')+(phase==='OOP'&&!pairingValid?' *':''):(active&&lineup?'—':'');
      const fe=p?tacticData?.roleFit?.entries?.find(e=>e.phase===phase&&e.slot===s.index&&e.personUid===p.personUid):null;
      const fitText=!fe?'':fe.keyMean==null?(fe.status==='PLAYER_DETAILS_MISSING'?'상세 미수집':'역할 정의 없음'):`핵심 ${fe.keyMean.toFixed(1)}${fe.missingCount?` (${fe.keyCount-fe.missingCount}/${fe.keyCount})`:''}${fe.preferredMean!=null?` · 보조 ${fe.preferredMean.toFixed(1)}`:''} · 숙련 ${fe.familiarity??'—'}`;
      const fitTitle=fe?[(fe.weakest?.length?'약한 핵심 능력치: '+fe.weakest.map(w=>`${w.label} ${w.value}`).join(', '):''),(fe.roleName?fe.roleName+' · ':'')+(fe.keyListFm27Verified?'핵심 능력치 목록: FM27 화면 확인':'능력치 목록: C1(FM26 기준, FM27 간접 검증)')].filter(Boolean).join(' · '):'';
      const tr=document.createElement('tr');for(const text of [s.position,label||'미확인',who,fitText]){const td=document.createElement('td');td.textContent=text;tr.append(td);}if(fitTitle)tr.title=fitTitle;$(id).append(tr);
    }
  }
  $('tactic-raw').textContent=JSON.stringify({instructions:t.instructionsHex,mentality:t.mentality,IP:t.inPossession.map(s=>({position:s.positionMask,role:s.roleRaw})),OOP:t.outOfPossession.map(s=>({position:s.positionMask,role:s.roleRaw}))},null,2);
}
async function loadTactics(id,generation){
  tacticData=null;$('tactic-select').replaceChildren();$('tactic-select').disabled=true;$('tactic-message').textContent='이 파일의 저장된 전술이 없습니다. 전술 불러오기를 눌러 주세요.';renderTactic();if(!id)return;
  try{
    const response=await fetch('/api/tactics/'+encodeURIComponent(id)),body=await response.json();
    if(generation!==viewGeneration||id!==selectedProfileId)return;
    if(response.status===404)return;if(!response.ok)throw new Error(body.error||'전술 조회 실패');
    if(body.profileId!==id)throw new Error('선택한 파일과 전술 자료가 다릅니다.');
    tacticData=body;for(const t of body.tactics.records){const o=document.createElement('option');o.value=String(t.index);o.textContent=`${t.index+1}번 · ${t.name}${t.index===body.tactics.selectedIndex?' · 게임 선택':''}`;$('tactic-select').append(o);}
    $('tactic-select').value=String(body.tactics.selectedIndex);$('tactic-select').disabled=busy;
    $('tactic-message').textContent=`전술 ${body.tactics.records.length}개 · 수집 ${time(body.capturedAtUtc)} · 게임 날짜 ${body.gameDate||'—'} · 이력 ${body.history.length}개`;renderTactic();
  }catch(e){if(generation===viewGeneration&&id===selectedProfileId)$('tactic-message').textContent='전술을 불러오지 못했습니다: '+e.message;}
}
$('tactic-select').addEventListener('change',renderTactic);
$('tactics').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;$('tactic-message').textContent='현재 파일의 1군 전술을 읽고 저장합니다.';
  try{const result=await request('/api/tactics/collect',{method:'POST',headers:{'X-FM27-Action':'collect'}});await reload(result.profileId);$('tactic-message').textContent=result.message+' · '+$('tactic-message').textContent;}
  catch(e){try{await reload();}catch{}$('tactic-message').textContent=e.message;}
  finally{controls(false);}
});
let matchList=[],matchData=null,matchView='main';
const minuteText=p=>{const m=p.minutes;if(!m)return '—';if(!m.minutes)return '0';return `${m.minutes}${m.onMinute?` (↑${m.onMinute}')`:''}${m.offMinute?(m.basis==='SENT_OFF'?` (퇴장 ${m.offMinute}')`:` (↓${m.offMinute}')`):''}`;};
const matchMain=[['출전',minuteText],['평점',p=>p.rating==null||!(p.distanceKm>0)?'—':p.rating.toFixed(1)],['득점',p=>p.counts.goals],['도움',p=>p.counts.assists],['슈팅(유효)',p=>`${p.counts.shots} (${p.counts.shotsOnTarget})`],
  ['xG',p=>p.expectedGoals.toFixed(2)],['xA',p=>p.expectedAssists.toFixed(2)],['패스 성공/시도',p=>`${p.counts.passesCompleted}/${p.counts.passesAttempted}`],['중요 패스',p=>p.counts.keyPasses],
  ['태클 성공/시도',p=>`${p.counts.tacklesCompleted}/${p.counts.tacklesAttempted}`],['가로채기',p=>p.counts.interceptions],['공중볼 승/경합',p=>`${p.counts.aerialsWon}/${p.counts.aerialsAttempted}`],
  ['소유권 획득/상실',p=>`${p.counts.possessionWon}/${p.counts.possessionLost}`],['이동 거리',p=>p.distanceKm.toFixed(1)+'km'],['경고',p=>p.counts.yellowCards?`${p.counts.yellowCards}${p.yellowCardMinute?` (${p.yellowCardMinute}')`:''}`:'']];
function matchColumns(){
  if(matchView==='main')return matchMain;
  return [['출전',minuteText],['평점',matchMain[1][1]],['이동 거리 (km)',p=>p.distanceKm.toFixed(2)],['xG',matchMain[5][1]],['xA',matchMain[6][1]],
    ...(matchData?.fields||[]).map(f=>[f.label,p=>p.counts[f.key]??'—']),['경고 시각',p=>p.yellowCardMinute?p.yellowCardMinute+"'":'']];
}
// Unused substitutes can carry a default rating (6.70 observed), so appearance = distance covered > 0.
function playerLabel(p){return (p.name||'이름 미확인')+(p.substitute?' (교체 명단)':'')+(p.distanceKm>0?'':' · 미출전')+(p.injury?` · 부상 ${p.injury.minute}'`:'')+(p.sendingOff?` · 퇴장${p.sendingOff.minute==null?'':' '+p.sendingOff.minute+"'"}`:'');}
function renderMatchSide(side,headId,rowsId,sideName){
  const cols=matchColumns(),head=document.createElement('tr');
  for(const label of ['선수',...cols.map(c=>c[0])]){const th=document.createElement('th');th.textContent=label;head.append(th);}
  $(headId).replaceChildren(head);$(rowsId).replaceChildren();
  for(const raw of side?.players||[]){const p={...raw,minutes:matchData?.minutes?.find(m=>m.side===sideName&&m.order===raw.order&&m.personUid===raw.personUid),injury:matchData?.injuries?.find(i=>i.side===sideName&&i.personUid===raw.personUid),sendingOff:matchData?.sendingOffs?.find(s=>s.side===sideName&&s.personUid===raw.personUid)};const tr=document.createElement('tr');
    for(const value of [playerLabel(p),...cols.map(c=>c[1](p))]){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}
    $(rowsId).append(tr);}
}
function renderTeamStats(m){
  const rows=matchData?.teamStats||[];$('match-team-rows').replaceChildren();$('match-team').hidden=!m||!rows.length;if(!m)return;
  $('match-team-home').textContent=m.home.clubName||'홈';$('match-team-away').textContent=m.away.clubName||'원정';
  for(const t of rows){const tr=document.createElement('tr');
    for(const [v,lead] of [[t.home,t.homeValue>t.awayValue],[t.label,false],[t.away,t.awayValue>t.homeValue]]){const td=document.createElement('td');td.textContent=String(v);if(lead)td.className='lead';tr.append(td);}
    $('match-team-rows').append(tr);}
}
function renderInjuries(m){
  const list=matchData?.injuries||[];$('match-injuries').hidden=!m;if(!m){$('match-sendoffs').hidden=true;return;}
  const side=i=>(i.side==='home'?m.home:m.away).clubName||'';
  const reds=matchData?.sendingOffs||[];$('match-sendoffs').hidden=!m||!reds.length;
  $('match-sendoffs').textContent='퇴장: '+reds.map(s=>`${s.name||'이름 미확인'} ${s.minute==null?'시각 미확인':s.minute+"'"} (${side(s)}${s.secondYellow?' · 경고 누적':''})`).join(', ');
  $('match-injuries').textContent=m.events==null?'경기 중 부상: 이 수집본에는 사건 목록이 없어 알 수 없습니다.':!list.length?'경기 중 부상으로 교체된 선수 없음':'경기 중 부상: '+list.map(i=>`${i.name||'이름 미확인'} ${i.minute}' (${side(i)}${i.injuryName?' · '+i.injuryName:''}${i.expectedReturnDate?' · 복귀 예상 '+i.expectedReturnDate:''})`).join(', ');
}
function renderMatch(){
  const m=matchData?.match;$('match-summary').hidden=!m;renderTeamStats(m);renderInjuries(m);
  if(!m){for(const [h,r] of [['match-own-head','match-own-rows'],['match-opp-head','match-opp-rows']]){$(h).replaceChildren();$(r).replaceChildren();}return;}
  const own=m.ownSide==='home'?m.home:m.away,opp=m.ownSide==='home'?m.away:m.home,g=x=>x==null?'?':x;
  $('match-summary').textContent=`${m.matchDate||'날짜 미확인'} · ${m.home.clubName||'홈'} ${matchScoreText(matchData.score,matchData.scoreBasis,m.home.goals,m.away.goals)} ${m.away.clubName||'원정'} · 우리 팀 ${m.ownSide==='home'?'홈':'원정'} · 수집 ${time(matchData.capturedAtUtc)}`;
  $('match-own-title').textContent=`우리 팀 · ${own.clubName||''}`;$('match-opp-title').textContent=`상대 팀 · ${opp.clubName||''}`;
  const ownName=m.ownSide,oppName=m.ownSide==='home'?'away':'home';renderMatchSide(own,'match-own-head','match-own-rows',ownName);renderMatchSide(opp,'match-opp-head','match-opp-rows',oppName);
}
// 0.27 pass map: stored values of the game's pass map panel (sent by the FM27PassMapBridge plugin).
const passColours=['#6480af','#00a093','#d6e998','#4deb3c'],svgNs='http://www.w3.org/2000/svg';
function svg(tag,attrs){const e=document.createElementNS(svgNs,tag);for(const [k,v] of Object.entries(attrs||{}))e.setAttribute(k,String(v));return e;}
function renderPassMap(pm,m){
  const has=!!(pm&&m);$('passmap-body').hidden=!has;$('passmap-rows').replaceChildren();
  if(!has)return;const map=pm.passMap,pts=map.payload.points,box=$('passmap-svg');box.replaceChildren();
  const L=map.payload.pitchLength,W=map.payload.pitchWidth,X=x=>x,Y=y=>-y,line={fill:'none',stroke:'#c9d6dc','stroke-width':0.3};
  const defs=svg('defs');passColours.forEach((c,i)=>{const mk=svg('marker',{id:'pm-arrow-'+i,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:4,markerHeight:4,orient:'auto-start-reverse'});mk.append(svg('path',{d:'M0,0 L10,5 L0,10 z',fill:c}));defs.append(mk);});box.append(defs);
  box.append(svg('rect',{x:-W/2,y:-L/2,width:W,height:L,...line}),svg('line',{x1:-W/2,y1:0,x2:W/2,y2:0,...line}),svg('circle',{cx:0,cy:0,r:9.15,...line}),
    svg('rect',{x:-20.16,y:-L/2,width:40.32,height:16.5,...line}),svg('rect',{x:-20.16,y:L/2-16.5,width:40.32,height:16.5,...line}));
  const r=2.1,sorted=[...pm.links].sort((a,b)=>a.level-b.level);
  for(const l of sorted){const a=pts[l.from],b=pts[l.to];if(!a?.visible||!b?.visible)continue;
    const dx=X(b.x)-X(a.x),dy=Y(b.y)-Y(a.y),len=Math.hypot(dx,dy);if(len<2*r+0.2)continue;const ux=dx/len,uy=dy/len,ox=-uy*0.7,oy=ux*0.7;
    box.append(svg('line',{x1:X(a.x)+ux*r+ox,y1:Y(a.y)+uy*r+oy,x2:X(b.x)-ux*r+ox,y2:Y(b.y)-uy*r+oy,stroke:passColours[l.level],'stroke-width':(0.35+0.9*l.scale).toFixed(2),'marker-end':`url(#pm-arrow-${l.level})`}));}
  pts.forEach((p,i)=>{if(!p.visible)return;box.append(svg('circle',{cx:X(p.x),cy:Y(p.y),r,fill:'#e8e8e0',stroke:'#203541','stroke-width':0.4}));
    const t=svg('text',{x:X(p.x),y:Y(p.y)+0.8,'text-anchor':'middle','font-size':2.2,'font-weight':700,fill:'#203541'});t.textContent=String(i+1);box.append(t);});
  map.players.forEach((pl,i)=>{const tr=document.createElement('tr');for(const v of [i+1,pl.name||'이름 미확인',pts[i]?.passCompletion==null?'—':pts[i].passCompletion+'%']){const td=document.createElement('td');td.textContent=String(v);tr.append(td);}$('passmap-rows').append(tr);});
}
async function loadPassMap(id,m,generation){
  const choice=$('passmap-team');choice.onchange=null;choice.value='own';$('passmap-team-choice').hidden=true;
  $('match-passmap').hidden=!m;renderPassMap(null,m);if(!m)return;
  $('passmap-message').textContent='패스맵을 확인하는 중입니다.';
  const capture=$('match-select').value;
  try{const response=await fetch('/api/passmaps/'+encodeURIComponent(id)+'/'+encodeURIComponent(m.matchId));const body=await response.json();
    if(generation!==viewGeneration||id!==selectedProfileId||capture!==$('match-select').value)return;
    if(response.status===404){$('passmap-message').textContent='이 경기의 패스맵은 아직 저장되지 않았습니다. 경기 화면을 나간 뒤 양 팀 자료가 검증되면 자동 저장됩니다. 경기 보고서에서 우리 팀 패스맵을 열어 별도로 수집할 수도 있습니다.';return;}
    if(!response.ok)throw new Error(body.error||'패스맵을 불러오지 못했습니다.');
    const both=!!body.passMap.opponent && Array.isArray(body.opponentLinks);
    $('passmap-team-choice').hidden=!both;
    choice.onchange=()=>{
      const other=both && choice.value==='opponent';
      const pm=other?{passMap:body.passMap.opponent,links:body.opponentLinks}:body;
      const team=m[other?pm.passMap.side:pm.passMap.ownSide]?.clubName || (other?'상대 팀':'우리 팀');
      $('passmap-svg').setAttribute('aria-label',team+' 패스맵');
      $('passmap-message').textContent=`${team} · ${both?'양 팀 자동 저장':'게임 패스맵 화면에서 수집'} ${time(body.capturedAtUtc)} · 선수 ${pm.passMap.players.length}명 · 연결 ${pm.links.length}개`;
      renderPassMap(pm,m);
    };
    choice.onchange();
  }catch(e){if(generation===viewGeneration)$('passmap-message').textContent='패스맵을 불러오지 못했습니다: '+e.message;}
}
function showMatchView(kind){matchView=kind;for(const k of ['main','all'])$('match-view-'+k).className=k===kind?'secondary selected':'secondary';renderMatch();}
$('match-view-main').addEventListener('click',()=>showMatchView('main'));$('match-view-all').addEventListener('click',()=>showMatchView('all'));
async function showMatch(id,generation){
  const capture=$('match-select').value;matchData=null;renderMatch();matchTacticData=null;renderMatchTactic(null);loadPassMap(id,null,generation);if(!capture)return;
  try{const body=await request('/api/matches/'+encodeURIComponent(id)+'/captures/'+encodeURIComponent(capture));
    if(generation!==viewGeneration||id!==selectedProfileId||capture!==$('match-select').value)return;matchData=body;renderMatch();loadMatchTactic(id,body.match,generation);await loadPassMap(id,body.match,generation);}
  catch(e){if(generation===viewGeneration)$('match-message').textContent='경기 기록을 불러오지 못했습니다: '+e.message;}
}
// Seasons use the fixture tab's June 15 boundary (estimate); matches without a date form their own group.
const matchSeason=m=>m.matchDate?fixtureSeason(m.matchDate):'날짜 미확인';
// 0.27.6: final score after extra time (goals = 90 minutes); a shoot-out after a level score is a draw.
function matchFinal(score,h,a){return score&&score.homeAfterExtraTime!=null?[score.homeAfterExtraTime,score.awayAfterExtraTime]:[h,a];}
function matchScoreText(score,basis,h,a){const g=x=>x==null?'?':x,[fh,fa]=matchFinal(score,h,a),extra=[];
  if(score&&score.homeAfterExtraTime!=null)extra.push(`연장 · 90분 ${score.homeRegular}-${score.awayRegular}`);
  if(score&&score.homePenalties!=null)extra.push(`승부차기 ${score.homePenalties}-${score.awayPenalties}`);
  if(basis==='EXTRA_TIME_RESULT_UNKNOWN')extra.push('90분 점수 · 연장 결과 미확인');
  return `${g(fh)}-${g(fa)}`+(extra.length?` (${extra.join(' · ')})`:'');}
function matchOutcome(m){const [fh,fa]=matchFinal(m.score,m.homeGoals,m.awayGoals),g=m.ownSide==='home'?[fh,fa]:[fa,fh];return g[0]==null||g[1]==null?null:g[0]>g[1]?'win':g[0]<g[1]?'loss':'draw';}
function fillMatchSeason(id,generation){
  const season=$('match-season').value,rows=matchList.filter(m=>matchSeason(m)===season);$('match-select').replaceChildren();
  for(const m of rows){const o=document.createElement('option');o.value=m.captureId;const g=x=>x==null?'?':x;o.textContent=`${m.matchDate||'날짜 미확인'} · ${m.homeName||'홈'} ${matchScoreText(m.score,m.scoreBasis,m.homeGoals,m.awayGoals)} ${m.awayName||'원정'}`;$('match-select').append(o);}
  const t={win:0,draw:0,loss:0};for(const m of rows){const o=matchOutcome(m);if(o)t[o]++;}
  $('match-message').textContent=`${season}${season.includes('-')?' 시즌 (추정)':''} · 보관된 경기 ${rows.length}개 (${t.win}승 ${t.draw}무 ${t.loss}패) · 전체 ${matchList.length}개`;
  $('match-select').value=rows[0]?.captureId||'';$('match-select').disabled=busy||!rows.length;return showMatch(id,generation);
}
async function loadMatches(id,generation){
  matchList=[];matchData=null;$('match-select').replaceChildren();$('match-select').disabled=true;$('match-season').replaceChildren();$('match-season').disabled=true;$('match-message').textContent='이 파일의 저장된 경기 기록이 없습니다. 경기가 끝난 뒤 수집해 주세요.';renderMatch();if(!id)return;
  try{const body=await request('/api/matches/'+encodeURIComponent(id));if(generation!==viewGeneration||id!==selectedProfileId)return;
    matchList=body.matches;if(!matchList.length)return;
    const seasons=[...new Set(matchList.map(matchSeason))].sort((a,b)=>a==='날짜 미확인'?1:b==='날짜 미확인'?-1:b.localeCompare(a));
    for(const x of seasons){const o=document.createElement('option');o.value=x;o.textContent=x.includes('-')?x+' (추정)':x;$('match-season').append(o);}
    $('match-season').value=matchSeason(matchList[0]);$('match-season').disabled=busy;await fillMatchSeason(id,generation);
  }catch(e){if(generation===viewGeneration&&id===selectedProfileId)$('match-message').textContent='경기 기록을 불러오지 못했습니다: '+e.message;}
}
$('match-season').addEventListener('change',async()=>{await fillMatchSeason(selectedProfileId,viewGeneration);if(matchScope==='season')loadSeasonTotals(selectedProfileId,viewGeneration);});
let matchScope='match';
function showMatchScope(kind){matchScope=kind;for(const k of ['match','season'])$('match-scope-'+k).className=k===kind?'secondary selected':'secondary';
  $('match-season-view').hidden=kind!=='season';$('match-single-view').hidden=kind!=='match';if(kind==='season')loadSeasonTotals(selectedProfileId,viewGeneration);}
$('match-scope-match').addEventListener('click',()=>showMatchScope('match'));$('match-scope-season').addEventListener('click',()=>showMatchScope('season'));
async function loadSeasonTotals(id,generation){
  const season=$('match-season').value;$('season-total-rows').replaceChildren();
  if(!id||!season||!season.includes('-')){$('season-total-message').textContent='시즌을 선택해 주세요.';return;}
  $('season-total-message').textContent='시즌 합계를 계산하는 중입니다.';
  try{const t=await request('/api/matches/'+encodeURIComponent(id)+'/seasons/'+encodeURIComponent(season));
    if(generation!==viewGeneration||id!==selectedProfileId||season!==$('match-season').value)return;
    $('season-total-message').textContent=`${season} 시즌 (추정) · 보관된 경기 ${t.matchCount}개 (${t.won}승 ${t.drawn}무 ${t.lost}패) · 출전 선수 ${t.players.length}명`;
    for(const p of t.players){const tr=document.createElement('tr');
      const cells=[p.name||'이름 미확인',`${p.appearances} (${p.starts})`,p.minutes+"'",p.goals,p.assists,p.averageRating==null?'—':p.averageRating.toFixed(2),`${p.shots} (${p.shotsOnTarget})`,p.expectedGoals.toFixed(2),p.expectedAssists.toFixed(2),
        `${p.passesCompleted}/${p.passesAttempted}`,p.keyPasses,`${p.tacklesCompleted}/${p.tacklesAttempted}`,p.interceptions,p.yellowCards,p.distanceKm.toFixed(1)+'km'];
      for(const v of cells){const td=document.createElement('td');td.textContent=String(v);tr.append(td);}$('season-total-rows').append(tr);}
  }catch(e){if(generation===viewGeneration)$('season-total-message').textContent='시즌 합계를 불러오지 못했습니다: '+e.message;}
}
$('match-select').addEventListener('change',()=>showMatch(selectedProfileId,viewGeneration));
let autoSeen=null;
// 0.47.7: played fixtures without a stored match record (a match skipped to the result is gone from the game's buffer before the
// watcher sees it); opening that match report in the game stores it.
let missingAt=0,missingFullAt=null,missingSavedAt=null;
// 0.56: how old the stored parts are, in game days. Squads, transfers, club info and the player search are read only on request.
var freshData=null;
const freshAgain={club:'"구단 정보 수집·저장"을 누르면',players:'"전체 선수 수집·저장"을 누르면'};
function freshLine(target,key,show=true){
  const box=$('fresh-'+target),item=show?freshData?.items?.find(x=>x.key===key):null;box.hidden=!item||item.days===0;
  if(box.hidden){box.textContent='';return;}
  const old=item.level!=='fresh';box.className=old?'notice warning':'muted';box.textContent=item.message+(old?`${item.message.endsWith('.')?'':'.'} 게임을 켠 상태에서 ${freshAgain[key]||'"게임 연결·전체 수집"을 누르면'} 새로 읽습니다.`:'');
}
function showFresh(){
  freshLine('roster',selectedSquad,!$('roster-season').value);freshLine('season',selectedSquad,!!seasonArchives.length&&$('season-select').value===seasonArchives[0].season);
  for(const key of ['transfers','club','players'])freshLine(key,key);
  const box=$('fresh-ai'),old=(freshData?.items||[]).filter(x=>x.level!=='fresh');box.hidden=!old.length;box.className='notice warning';
  const when=x=>x.level==='ahead'?'이전 날짜로 다시 불러오기 전 자료':`${x.days}일 전${x.matches?`, 이후 경기 ${x.matches}개`:''}`,full=old.some(x=>x.key!=='players'),search=old.some(x=>x.key==='players');
  box.textContent=old.length?`AI가 사용할 자료 중 오래된 것: ${old.map(x=>`${x.label}(${when(x)})`).join(' · ')}. ${full?'"게임 연결·전체 수집"':''}${full&&search?'과 ':''}${search?'선수 검색 탭의 "전체 선수 수집·저장"':''}으로 새로 읽은 뒤 질문하면 더 정확합니다.`:'';
}
async function loadFresh(id,generation){
  if(!id||freshData?.profileId!==id){freshData=null;showFresh();}
  if(!id)return;
  try{const data=await request('/api/freshness/'+encodeURIComponent(id));if(generation!==undefined&&generation!==viewGeneration||id!==selectedProfileId)return;freshData=data;}
  catch{if(id!==selectedProfileId)return;freshData=null;}
  showFresh();
}
async function loadMissing(id,generation){
  loadFresh(id,generation);
  missingAt=Date.now();const box=$('match-missing');if(!box)return;if(!id){box.hidden=true;return;}
  try{const b=await request(`/api/matches/${encodeURIComponent(id)}/missing`);if(generation!==undefined&&generation!==viewGeneration||id!==selectedProfileId)return;
    if(!b.count){box.hidden=true;box.textContent='';return;}
    const list=b.matches.map(m=>`${m.date.slice(5).replace('-','/')} ${m.opponentName||'상대 미확인'}(${m.venue==='away'?'원정':'홈'}${m.competition?'·'+m.competition:''})`).join(', ');
    box.textContent=`경기 기록이 저장되지 않은 경기 ${b.count}개: ${list}${b.count>b.matches.length?' 외':''}. 게임에서 그 경기의 경기 보고서를 열면 자동으로 저장됩니다(결과만 넘긴 경기는 이렇게 빠질 수 있습니다. 오래된 경기는 게임에 자료가 남아 있지 않을 수 있습니다).`;box.hidden=false;
  }catch{box.hidden=true;}
}
if(typeof setInterval==='function')setInterval(async()=>{if(busy)return;try{const st=await request('/api/matches/auto');renderAuto(st);{const fa=st.full?.lastResult?.atUtc||null,sa=st.lastResult?.status==='Saved'?st.lastResult.atUtc:null;if(selectedProfileId&&(Date.now()-missingAt>60000||fa!==missingFullAt||sa!==missingSavedAt)){missingFullAt=fa;missingSavedAt=sa;loadMissing(selectedProfileId);}}if(!$('panel-matches')||$('panel-matches').hidden)return;const id=st.lastResult?.captureId;if(st.lastResult?.status==='Saved'&&id&&id!==autoSeen){const first=autoSeen===null;autoSeen=id;if(!first&&selectedProfileId)loadMatches(selectedProfileId,viewGeneration);}}catch{}},10000);
async function loadAuto(){
  try{const st=await request('/api/matches/auto');renderAuto(st);}catch(e){$('match-auto').textContent='자동 수집 상태를 확인하지 못했습니다: '+e.message;}
}
function renderAuto(st){
  renderFullAuto(st);
  const r=st.lastResult;$('match-auto-toggle').textContent=st.enabled?'자동 수집 끄기':'자동 수집 켜기';
  $('match-auto').textContent=`자동 수집 ${st.enabled?'켜짐':'꺼짐'} · ${st.enabled?(st.gameVerified?'게임 확인됨':'게임 확인 대기'):''}${r?` · 최근: ${r.message} (${time(r.atUtc)})`:''}`;
}
// 0.50.3: encrypted phone copy uploaded after each full collection (absent when it is not switched on).
function phoneText(p){if(!p)return '';return ' · 폰 사본: '+(p.running?'올리는 중':p.status==='Failed'?`올리지 못함 (${time(p.atUtc)}, 나중에 다시 시도): ${p.message}`:p.status==='Published'?`최근 확인 ${time(p.atUtc)}${p.pending?' · 다음 올리기 대기':''}`:p.pending?'올리기 대기':'켜짐');}
// 0.31: full collection after each own match; needs the match watch, which reports the finished match.
function renderFullAuto(st){
  const f=st.full;if(!f)return;const on=f.enabled&&st.enabled;
  $('full-auto-toggle').textContent=f.enabled?'경기 후 자동 수집 끄기':'경기 후 자동 수집 켜기';
  $('full-auto').textContent=`경기 후 자동 수집(전술·경기 일정·순위표) ${on?'켜짐':f.enabled?'대기 (경기 기록 자동 수집이 꺼져 있습니다)':'꺼짐'}${f.runningStep?` · 수집 중: ${f.match} — ${f.runningStep}`:''}${f.lastResult?` · 최근: ${f.lastResult.message} (${time(f.lastResult.atUtc)}) · 화면 반영은 저장 자료 새로고침`:''}${phoneText(st.phone)}`;
}
$('full-auto-toggle').addEventListener('click',async()=>{
  try{const cur=await request('/api/matches/auto');renderAuto(await request('/api/matches/auto',{method:'POST',headers:{'X-FM27-Action':'collect','Content-Type':'application/json'},body:JSON.stringify({fullEnabled:!cur.full?.enabled})}));}
  catch(e){$('full-auto').textContent=e.message;}
});
if(typeof setInterval==='function')loadAuto();
$('match-auto-toggle').addEventListener('click',async()=>{
  try{const cur=await request('/api/matches/auto');const st=await request('/api/matches/auto',{method:'POST',headers:{'X-FM27-Action':'collect','Content-Type':'application/json'},body:JSON.stringify({enabled:!cur.enabled})});renderAuto(st);}
  catch(e){$('match-auto').textContent=e.message;}
});
$('matches').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;$('match-message').textContent='게임에 마지막으로 불러온 경기 기록을 읽습니다.';
  try{const result=await request('/api/matches/collect',{method:'POST',headers:{'X-FM27-Action':'collect'}});await reload(result.profileId);$('match-message').textContent=result.message+' · '+$('match-message').textContent;}
  catch(e){try{await reload();}catch{}$('match-message').textContent=e.message;}
  finally{controls(false);}
});
const menuTabs=['roster','season','fixtures','league','tactics','matches','transfers','club','players','live','analysis','ai'];
function showTab(name){for(const t of menuTabs){const on=t===name;$('tab-'+t).className=on?'tab selected':'tab';if($('tab-'+t).setAttribute)$('tab-'+t).setAttribute('aria-selected',String(on));$('panel-'+t).hidden=!on;}}
// The menu stays pinned, so a tab opened far down the page starts at its top instead of mid-content.
function showTabTop(name){const panel=$('panel-'+name),nav=$('tab-'+name).parentElement;if(!panel.getBoundingClientRect||!nav?.getBoundingClientRect)return;const gap=panel.getBoundingClientRect().top-nav.getBoundingClientRect().bottom;if(gap<0)window.scrollBy(0,gap);}
for(const t of menuTabs)$('tab-'+t).addEventListener('click',()=>{showTab(t);showTabTop(t);if(t==='players'&&playersLoaded!==selectedProfileId)playersLoad();liveActive(t==='live');if(t==='analysis'){loadAnalysis();if(trOn)loadTrend();}if(t==='ai'){if(!aiStatusLoaded)aiLoadStatus(false);else if(aiIsGPT())aiLoadGPTUsage();aiLoadHistory();aiLoadUsage();}});
const aiIsGPT=()=>$('ai-provider').value==='gpt';
const aiClaudeModels={sonnet:'Claude Sonnet',opus:'Claude Opus',haiku:'Claude Haiku',fable:'Claude Fable'};
const aiClaudeLevels=['low','medium','high','xhigh','max'];
const aiDefaultGPT={codex:['low','medium','high']};
let aiStatusSeq=0,aiGPTReady=false,aiGPTModels=aiDefaultGPT,aiUsageSeq=0;
function aiModelName(key){
  if(key==='codex')return 'GPT (Codex 기본 모델)';
  if(key.startsWith('gpt-'))return key.replace(/^gpt-/,'GPT-').replace(/-([a-z])/g,(_,c)=>' '+c.toUpperCase());
  return aiModelLabels[key]||key;
}
function aiFill(select,keys,format,preferred,fallback){
  select.replaceChildren(...keys.map(key=>{const o=document.createElement('option');o.value=key;o.textContent=format(key);return o;}));
  select.value=keys.includes(preferred)?preferred:keys.includes(fallback)?fallback:keys[0];
}
function aiPreference(key,value){
  try{const id='fm27.ai.'+$('ai-provider').value+'.'+key;if(value!==undefined)localStorage.setItem(id,value);return localStorage.getItem(id);}catch{return null;}
}
function aiLevels(preferred){
  const levels=aiIsGPT()?aiGPTModels[$('ai-model').value]||aiDefaultGPT.codex:aiClaudeLevels;
  aiFill($('ai-effort'),levels,k=>aiEffortLabels[k]||k,preferred,'medium');
}
function aiModels(model,level){
  const gpt=aiIsGPT();
  aiFill($('ai-model'),Object.keys(gpt?aiGPTModels:aiClaudeModels),k=>gpt?aiModelName(k):aiClaudeModels[k],model,gpt?'codex':'sonnet');
  aiLevels(level);
}
function aiSelectProvider(){
  try{localStorage.setItem('fm27.ai.provider',$('ai-provider').value);}catch{}
  aiModels(aiPreference('model'),aiPreference('level'));
  $('ai-usage').hidden=true;
  aiLoadStatus(true);
  if(!aiIsGPT())aiLoadUsage();
}
async function aiLoadGPTUsage(){
  const seq=++aiUsageSeq,el=$('ai-usage');
  let parts=[];
  try{
    const r=await request('/api/ai/codex/usage');
    parts=(r.windows||[]).filter(w=>typeof w.usedPercent==='number').map(w=>{
      const m=w.minutes,label=m===10080?'주간':!m?'한도':m%60===0?(m/60)+'시간':m+'분';
      return label+' '+w.usedPercent+'% 사용'+(w.resetsAt?' (초기화 '+aiUsageTime(w.resetsAt)+')':'');
    });
  }catch{}
  if(seq!==aiUsageSeq||!aiIsGPT())return;
  el.className='ai-usage muted';el.hidden=false;
  el.textContent='GPT · Codex 사용량 '+(parts.length?parts.join(' · '):'조회 불가');
}
function aiGPTStatus(s){
  if(!s.installed)return 'Codex CLI를 설치하세요.';
  if(!s.loggedIn)return '터미널에서 codex login으로 ChatGPT에 로그인하세요.';
  return '● ChatGPT 로그인됨 · '+s.version+(s.busy?' · 분석 진행 중':'');
}

let aiFollowUpId=null,aiHistoryItems=[],aiStatusLoaded=false,aiController=null,aiText='',aiRenderPending=false;
const aiToolNames={fm_shape_trend:'여러 경기 추세',fm_shape:'경기 분석',fm_live:'실시간 경기',fm_club:'구단 정보',fm_player_search:'선수 검색',WebSearch:'웹 검색',fm_overview:'개요',fm_squad:'선수단',fm_player:'선수 상세',fm_tactics:'전술',fm_fixtures:'경기 일정',fm_standings:'순위표',fm_matches:'경기 목록',fm_match:'경기 기록',fm_season_totals:'시즌 합계',fm_transfers:'이적 기록'};
function aiStatusText(s){if(!s.installed)return 'Claude Code가 설치돼 있지 않습니다. 설치 후 터미널에서 claude를 실행해 로그인하세요.';if(!s.loggedIn)return `Claude Code ${s.version||''} · 로그인 안 됨. 터미널에서 claude를 실행해 /login으로 로그인하세요.`;return `● 로그인됨 · Claude Code ${s.version||''}${s.subscription?' · '+s.subscription:''}${s.busy?' · 분석 진행 중':''}`;}
async function aiLoadStatus(refresh){const seq=++aiStatusSeq,gpt=aiIsGPT();aiGPTReady=false;$('ai-status').textContent='AI 연결 상태를 확인하는 중입니다.';try{const s=await request(gpt?'/api/ai/codex/status':'/api/ai/status'+(refresh?'?refresh=true':''));if(seq!==aiStatusSeq)return;aiGPTReady=gpt&&s.loggedIn;
if(gpt){
  const first=aiGPTModels===aiDefaultGPT;
  aiGPTModels=s.models?.codex?s.models:aiDefaultGPT;
  aiModels(first?aiPreference('model'):$('ai-model').value,first?aiPreference('level'):$('ai-effort').value);
  if(!s.models?.codex){$('ai-usage').hidden=false;$('ai-usage').textContent='모델 선택과 사용량을 보려면 Analyzer 0.39.0을 실행하세요.';}
  else if(s.loggedIn)aiLoadGPTUsage();else $('ai-usage').hidden=true;
}
$('ai-status').textContent=gpt?aiGPTStatus(s):aiStatusText(s);$('ai-status').className=s.installed&&s.loggedIn?'notice success':'notice error';aiStatusLoaded=true;}catch(e){if(seq!==aiStatusSeq)return;$('ai-status').textContent=gpt?'GPT 연결 상태를 확인할 수 없습니다. Analyzer를 0.38.0 이상으로 다시 실행한 뒤 상태를 새로고침하세요.':e.message;$('ai-status').className='notice error';}}
// 0.52: web sources are shown as links; only http(s) addresses, opened in a new tab.
const aiLinkPattern=/^\[([^\]]+)\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)$/;
function aiLink(label,url){const el=document.createElement('a');el.textContent=label;el.href=url;el.target='_blank';el.rel='noopener noreferrer';return el;}
function aiInline(parent,text){const parts=String(text).split(/(\[[^\]]+\]\(https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*\)|\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s<>()\[\]|*`]+)/);for(const part of parts){if(!part)continue;let el;const link=aiLinkPattern.exec(part);if(link)el=aiLink(link[1],link[2]);else if(/^https?:\/\//.test(part)){const url=part.replace(/[.,;:!?'"]+$/,'');parent.append(aiLink(url,url));if(url.length===part.length)continue;el=document.createElement('span');el.textContent=part.slice(url.length);}else if(part.startsWith('**')&&part.endsWith('**')&&part.length>4){el=document.createElement('strong');if(/https?:\/\//.test(part))aiInline(el,part.slice(2,-2));else el.textContent=part.slice(2,-2);}else if(part.startsWith('`')&&part.endsWith('`')&&part.length>2){el=document.createElement('code');el.textContent=part.slice(1,-1);}else{el=document.createElement('span');el.textContent=part;}parent.append(el);}}
function aiCells(line){return line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(c=>c.trim());}
// Coordinate tables in answers (player | x | z, time | ball (x, z) | player (x, z), ...) are drawn on a pitch; the numbers stay in a
// closed "좌표 보기". Metres from the centre: x is the width, z the length. The goal the last positions are nearest to is drawn at the
// top, and x keeps its sign only when that goal is at z+, so left/right are as seen when facing it (checked against 12 stored matches).
function aiPitchData(rows){
  const clean=s=>String(s??'').replace(/[*`]/g,'').replace(/\u2212/g,'-').trim(),name=s=>clean(s).replace(/(?:^|\s*)위치$/,'').trim();
  const num=s=>{const m=/^\(?\s*([+-]?\d+(?:\.\d+)?)\s*m?\s*\)?$/.exec(clean(s));return m?Number(m[1]):null;};
  const head=(rows[0]||[]).map(clean),body=rows.slice(1),cols=[];let y=false;
  for(let c=1;c<head.length;c++){
    const pair=/^(.*?)[\s(]*\bx\s*,\s*([yz])\s*\)?$/i.exec(head[c]),x=/^(?:(.*)\s)?x$/i.exec(head[c]),z=/^(?:(.*)\s)?([yz])$/i.exec(head[c+1]||'');
    if(pair){cols.push({name:name(pair[1]),read:r=>{const m=/^\(?([^,()]+),([^,()]+)\)?$/.exec(clean(r[c]));return m?[num(m[1]),num(m[2])]:[null,null];}});y=y||/y/i.test(pair[2]);}
    else if(x&&z&&(x[1]||'')===(z[1]||'')){const at=c;cols.push({name:name(x[1]),read:r=>[num(r[at]),num(r[at+1])]});y=y||/y/i.test(z[2]);c++;}
  }
  if(!cols.length)return null;
  const byTime=/시각|시간|시점/.test(head[0])||body.length>0&&body.every(r=>/^\d+(?::\d\d|분)/.test(clean(r[0])));
  const point=(r,col,label)=>{const [px,pz]=col.read(r);return px==null||pz==null?null:{x:px,z:pz,label};};
  const subjects=(byTime?cols.map(col=>({name:col.name,points:body.map(r=>point(r,col,clean(r[0])))})):body.map(r=>({name:clean(r[0]),points:cols.map(col=>point(r,col,col.name))})))
    .map(s=>({...s,ball:/^공(?:의)?$/.test(s.name),points:s.points.filter(Boolean)})).filter(s=>s.points.length);
  const all=subjects.flatMap(s=>s.points);
  if(all.length<2||all.some(p=>Math.abs(p.x)>45||Math.abs(p.z)>60))return null;
  const ends=(subjects.some(s=>s.ball)?subjects.filter(s=>s.ball):subjects).map(s=>s.points.at(-1).z),dir=y||ends.reduce((a,b)=>a+b,0)>=0?1:-1;
  for(const p of all){p.u=p.x*dir;p.v=-p.z*dir;}
  return {subjects,moving:subjects.some(s=>s.points.length>1),attackUp:y};
}
function aiPitch(data){
  const all=data.subjects.flatMap(s=>s.points),top=-57.5,bottom=Math.min(57.5,Math.max(-20,Math.max(...all.map(p=>p.v))+6)),h=bottom-top,fs=h>70?2.7:2.2;
  const line={fill:'none',stroke:'#cfe8d6','stroke-opacity':.7,'stroke-width':.3},colours=['#5aa9ff','#ff9f5a','#7ddc7d','#e58cff','#ffd75a','#ff7d8e'];
  const svg=liveSvg('svg',{viewBox:`-37 ${top} 74 ${h.toFixed(2)}`,role:'img','aria-label':'경기장 위치 그림: '+data.subjects.map(s=>s.name).filter(Boolean).join(', ')});
  svg.append(liveSvg('rect',{x:-34,y:-52.5,width:68,height:105,...line,fill:'#123524'}),liveSvg('line',{x1:-34,x2:34,y1:0,y2:0,...line}),liveSvg('circle',{cx:0,cy:0,r:9.15,...line}));
  for(const g of [-1,1]){const box=(w,d)=>liveSvg('rect',{x:-w/2,y:g<0?-52.5:52.5-d,width:w,height:d,...line});
    svg.append(box(40.32,16.5),box(18.32,5.5),liveSvg('circle',{cx:0,cy:g*41.5,r:.3,fill:'#cfe8d6'}),liveSvg('rect',{x:-3.66,y:g<0?-54.5:52.5,width:7.32,height:2,...line,stroke:'#ffffff','stroke-opacity':1}));}
  const labels=[],taken=all.map(p=>[p.u-1.3,p.v-1.3,p.u+1.3,p.v+1.3]);let colour=0;
  for(const s of data.subjects){const fill=s.ball?'#ffffff':data.moving?colours[colour++%colours.length]:colours[0],path=s.points.length>1,r=s.ball?.9:1.4;
    if(path)svg.append(liveSvg('polyline',{points:s.points.map(p=>`${p.u.toFixed(2)},${p.v.toFixed(2)}`).join(' '),fill:'none',stroke:fill,'stroke-width':.45,'stroke-opacity':.8,...(s.ball?{'stroke-dasharray':'1.2 .8'}:{})}));
    s.points.forEach((p,i)=>{const last=i===s.points.length-1,start=path&&i===0,dot=liveSvg('circle',{cx:p.u.toFixed(2),cy:p.v.toFixed(2),r:last?r:start?1:.6,fill:start?'#123524':fill,stroke:start?fill:'#0b131b','stroke-width':start?.45:.25});
      dot.append(liveSvg('title',{},[s.name,p.label].filter(Boolean).join(' ')));svg.append(dot);
      if(last)labels.push({p,fill,text:path?[s.name,p.label].filter(Boolean).join(' '):s.name||p.label,size:fs});else if(start&&p.label)labels.push({p,fill,text:p.label,size:fs*.8});});}
  // Each label takes the first free spot around its dot; farther spots get a thin line back to the dot.
  for(const l of labels.sort((a,b)=>b.size-a.size)){if(!l.text)continue;const w=[...l.text].reduce((n,c)=>n+(c.charCodeAt(0)>0x2e80?1:.6),0)*l.size,t=l.size*1.1;let best=null;
    for(const gap of [1.7,4.5,7.5])for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0],[1,1],[-1,1],[1,-1],[-1,-1]]){
      const cx=l.p.u+dx*(gap+w/2),cy=l.p.v+dy*(gap+t/2),b=[cx-w/2,cy-t/2,cx+w/2,cy+t/2];
      let cost=gap/100;for(const o of taken)cost+=Math.max(0,Math.min(b[2],o[2])-Math.max(b[0],o[0]))*Math.max(0,Math.min(b[3],o[3])-Math.max(b[1],o[1]));
      if(b[0]<-36.5||b[2]>36.5||b[1]<top||b[3]>bottom)cost+=100;
      if(!best||cost<best.cost)best={cost,cx,cy,b,gap};}
    taken.push(best.b);if(best.gap>2)svg.append(liveSvg('line',{x1:l.p.u,y1:l.p.v,x2:best.cx,y2:best.cy,stroke:l.fill,'stroke-width':.15,'stroke-opacity':.7}));
    svg.append(liveSvg('text',{x:best.cx.toFixed(2),y:(best.cy+l.size*.36).toFixed(2),'text-anchor':'middle','font-size':l.size.toFixed(2),'font-weight':600,fill:data.moving?l.fill:'#ffffff',stroke:'#0b131b','stroke-width':.45,'paint-order':'stroke'},l.text));}
  return svg;
}
function aiPitchFigure(rows,table){
  const data=aiPitchData(rows);if(!data)return null;
  const box=document.createElement('div');box.className='ai-pitch';
  const note=document.createElement('p');note.className='muted';note.textContent=(data.attackUp?'위쪽이 공격 방향입니다.':'가까운 쪽 골문을 위에 그렸습니다. 좌우는 그 골문을 바라본 방향입니다.')+(data.moving?' 빈 원은 시작, 큰 원은 마지막 위치입니다.':'');
  const more=document.createElement('details'),summary=document.createElement('summary');summary.textContent='좌표 보기';more.append(summary,table);
  box.append(aiPitch(data),note,more);return box;
}
function aiRender(text){const root=$('ai-answer');const nodes=[];const lines=String(text).split('\n');let i=0,list=null;
  while(i<lines.length){const line=lines[i];
    // 0.47.3: fenced code blocks (text diagrams, pitch sketches) keep their spacing; an unclosed block while streaming runs to the end.
    const fence=/^\s*```/.exec(line);
    if(fence){list=null;const body=[];i++;while(i<lines.length&&!/^\s*```\s*$/.test(lines[i])){body.push(lines[i]);i++;}i++;
      const pre=document.createElement('pre');pre.className='ai-pre';const code=document.createElement('code');code.textContent=body.join('\n');pre.append(code);nodes.push(pre);continue;}
    if(/^\s*\|.*\|\s*$/.test(line)){list=null;const rows=[];while(i<lines.length&&/^\s*\|.*\|\s*$/.test(lines[i])){if(!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i]))rows.push(aiCells(lines[i]));i++;}const wrap=document.createElement('div');wrap.className='table-wrap';const table=document.createElement('table');rows.forEach((r,ri)=>{const tr=document.createElement('tr');for(const c of r){const cell=document.createElement(ri===0?'th':'td');aiInline(cell,c);tr.append(cell);}table.append(tr);});wrap.append(table);nodes.push(aiPitchFigure(rows,wrap)||wrap);continue;}
    const h=/^(#{1,4})\s+(.*)$/.exec(line);
    if(h){list=null;const el=document.createElement('h4');aiInline(el,h[2]);nodes.push(el);}
    else if(/^\s*([-*]|\d+\.)\s+/.test(line)){if(!list){list=document.createElement('ul');nodes.push(list);}const li=document.createElement('li');aiInline(li,line.replace(/^\s*([-*]|\d+\.)\s+/,''));list.append(li);}
    else if(line.trim()===''){list=null;}
    else{list=null;const p=document.createElement('p');aiInline(p,line);nodes.push(p);}
    i++;}
  root.replaceChildren(...nodes);}
function aiSchedule(){if(aiRenderPending)return;aiRenderPending=true;setTimeout(()=>{aiRenderPending=false;aiRender(aiText);},120);}
// One report contract for both providers, with a reversible history label.
const rMatch='fm_matches를 official=true와 기간(from/to 또는 season)으로 호출해 마지막 페이지까지 읽고 친선 제외 공식전(기념 경기도 제외)을 집계한다. 응답의 전체·대회별·월별 합계와 경기별 줄을 쓰고 대회 미확인 경기 수를 밝힌다. 승부차기와 경기 점수는 구분한다. 대회별·월별 경기/승무패/득실/경기당 xG·xGA/클린시트와 리그 홈·원정 승점을 표로 비교한다. 지표가 없는 경기는 분모에서 제외한다. 주요 승리와 부진 경기만 fm_match로 열어 기여 선수를 연결한다. passMap=true로 확인한 패스맵만 전개 분석에 사용한다.';
const rPlayers='fm_squad의 1군 전원과 같은 기간·official=true의 fm_season_totals 출전자를 대조해 이적한 출전자도 포함한다. 포지션별 선수/경기/분/골/도움/공격P·90분/평점/성적 등급 표와 개인별 평가를 제시한다. 공격P·90분=(골+도움)×90÷출전분. 수비·GK는 수비·선방 지표를 우선하고 미출전·표본 부족은 등급을 보류한다.';
const rTactic='fm_tactics와 fm_squad를 대조해 소유·미소유 포메이션과 역할 전환, 팀 지침, 빌드업·압박·전환 취약점을 진단한다. fm_player에서 핵심 능력치와 역할 적합도를 확인한다. 제공된 적합도와 실전 성과가 다르면 유지·변경 판단의 근거를 쓴다.';
const rXI='중복 없는 선발 XI와 자리별 1순위·2순위·추가 자원 표, 강팀·약팀 상대 기용안을 제시한다.';
const rGrowth='fm_squad_changes(from, to)로 동일 선수 UID의 이전→현재 능력치 변화를 표로 비교하고 실제 비교한 수집 날짜(from/to.gameDate)를 밝힌다. 수집본이 없다고 나오면 그 비교만 보류한다. 영입 선수(joined)는 합류 후 첫 수집본부터의 변화를 비교 기간과 함께 별도 표로 쓰고 기존 선수와 순위를 섞지 않는다. 성장 MVP와 하락 주의 선수를 선정하고 원인은 단정하지 않는다.';
const rMarket='포지션/현재 전력/보강 필요도(별 0~5)/근거 표와 최우선 영입 대상의 나이·핵심 능력치 기준, 잔류·매각·임대·콜업 순서를 제안한다.';
const rSeason=[rMatch,'fm_standings로 순위·승점 차·컵 진행을 확인하고 지난 시즌 최종 순위는 fm_standings(season=지난 시즌)로 본다. 전 시즌 동기 대비 변화는 같은 기간의 fm_matches로 경기당 지표를 비교하고 이전 분석의 과제 해결 여부를 짚는다. 현재 순위를 과거 시점에 적용하지 않는다.',rPlayers,rTactic,'팀 MVP·영입생·유망주를 평가한다.'].join('\n');
const reportTypes={
 auto:['자동 · 질문에 맞춰 선택','질문에 맞는 공통 양식을 적용합니다. 아래 예시를 선택하거나 질문을 입력하세요.'],
 tactics:['전술 점검','소유·미소유 전환, 역할 적합도, 선발과 대안',[rTactic,rXI,'주요 경기 fm_match와 패스맵을 근거로 수정할 지침과 유지할 지침을 구분한다.']],
 month:['월별 경기 분석','월별 성적, 주요 경기, 선수 활약과 개선안',['지정 월 또는 마지막 공식전이 있는 달을 분석한다.',rMatch,'경기별 날짜·상대·결과·xG·xGA·등급 표와 이달의 MVP, 다음 달 개선안을 제시한다.']],
 half:['전반기 결산','대회 성적, 전 시즌 동기 비교, 전 선수 평가와 후반기 계획',['지정 기준일을 우선하고 미지정 시 시즌 시작부터 1월 말 또는 최근 경기 중 이른 시점까지로 명시한다. 기간 밖 기록이 포함된 시즌 누계는 사용하지 않고 fm_matches·fm_season_totals에 from/to를 지정한다.',rSeason,'후반기 목표와 로테이션을 제시한다.']],
 season:['시즌 결산','공식전 전체, 홈·원정, 전 선수 성적, MVP와 다음 시즌 과제',['진행 중인 시즌은 중간 결산으로 표시한다.',rSeason,rMarket]],
 squad:['선수단 능력치 평가','포지션별 비교표, 등급과 운영 방침, 베스트 XI',[rTactic,'GK·중앙 수비·측면·중앙 미드필더·공격형 미드필더·공격수별로 핵심 능력치를 행, 선수를 열로 비교한다. 1군 전원의 나이·강점·약점·추천 역할·능력치 등급·운영 방침을 정리한다. 능력치 등급과 시즌 실적은 분리한다.',rGrowth,rXI,rMarket]],
 growth:['선수 성장 분석','두 시점의 변화, 성장 MVP, 하락 주의와 육성 방향',[rGrowth,'비교 인원과 누락 인원을 명시하고 훈련·출전·임대 계획을 추천한다.']],
 transfers:['이적시장 평가','영입·방출 효과, 지출과 수입, 포지션별 변화',['fm_transfers와 전후 fm_squad 및 출전 기록을 대조한다. 영입·방출·임대, 확정액과 옵션을 구분한다. 선수별 비용·역할·실적·대체자·등급과 순지출을 정리한다.',rMarket]],
 next:['다음 시즌 준비','포지션별 뎁스, 보강 순위, 잔류·임대·매각 계획',[rTactic,rXI,'계약·부상과 유스 대안을 확인한다.',rMarket]],
 free:['자유 질문','정해진 양식 없이 입력한 질문으로 분석합니다.']
};
const reportMarker='\n\n[FM27 공통 분석 양식 v1]';
function reportDetect(q){
 if(/전반기.*(결산|평가|분석)/.test(q))return 'half';
 if(/시즌.*(결산|총평)|시즌 종료/.test(q))return 'season';
 if(/성장|능력치 변화/.test(q))return 'growth';
 if(/다음\s*시즌/.test(q))return 'next';
 if(/이적시장|영입.*방출/.test(q))return 'transfers';
 if(/능력치 평가|선수단 점검|로스터 평가/.test(q))return 'squad';
 if(/월.*경기|월별/.test(q))return 'month';
 if(/전술|역할 배치/.test(q))return 'tactics';
 return 'auto';
}
function reportQuestion(type,q){
 if(type==='free'||(type==='auto'&&!q))return q;
 const [title,,guide]=reportTypes[type==='auto'?reportDetect(q):type];
 const rules=guide?'구단·시즌·게임 기준일·집계 범위, 100점 만점 종합 평가와 등급, 핵심 결론부터 제시한다. 이어서 다음 순서로 번호를 붙인 제목과 표를 쓰고 실행 우선순위 3개로 마친다.\n'+guide.join('\n'):'질문에 직접 답하고 근거 수치와 비교표, 실행 제안을 필요한 만큼만 제시한다.';
 return '['+title+'] '+q+reportMarker+'\n'+rules+'\n먼저 fm_overview로 세이브를 확인한다. 사용자가 요청한 범위·기간을 우선한다. 이전 답변의 수치는 재검증한다. 확인한 수치와 해석·추천을 구분한다. 자료가 부족하면 빠진 항목과 이유를 밝힌다. 등급은 S+(압도적), S(탁월), A+/A/A-(우수), B+/B/B-(보통), C(미흡), D(부진)로 근거를 밝힌다. 점수와 등급은 AI 평가임을 명시한다. 한국어로 쓰고 표 각 줄 양끝에 |를 넣는다.';
}
function reportRead(raw){
 const end=raw.indexOf(reportMarker);
 if(end>=0)for(const [key,[name]] of Object.entries(reportTypes)){
   const prefix='['+name+'] ';
   if(raw.startsWith(prefix))return {key,q:raw.slice(prefix.length,end),label:raw.slice(0,end).trim()};
 }
 return {key:'free',q:raw,label:raw};
}
function reportLabel(raw){
 const name=reportRead(raw).label;
 return name.length>40?name.slice(0,40)+'…':name;
}
function reportSelect(key){
 $('ai-report').value=key;
 $('ai-report-note').textContent=reportTypes[key][1];
 const optional=!!reportTypes[key][2];
 $('ai-question-label').textContent=optional?'추가 요청 (선택)':'질문';
 $('ai-question').placeholder=optional?'기간이나 중점적으로 볼 선수를 입력하세요. 비워 두면 기본 기준으로 분석합니다.':'예: 이번 시즌 전술과 로스터를 점검해 줘.';
}
aiFill($('ai-report'),Object.keys(reportTypes),key=>reportTypes[key][0],'auto','auto');
reportSelect('auto');
$('ai-report').addEventListener('change',()=>reportSelect($('ai-report').value));

function aiBusy(on){$('ai-report').disabled=on;$('ai-provider').disabled=on;$('ai-image-add').disabled=on;$('ai-web').disabled=on;$('ai-history').disabled=on||!aiHistoryItems.length;$('ai-history-delete').disabled=on||!$('ai-history').value;$('ai-followup').disabled=on||!$('ai-history').value;$('ai-followup-clear').disabled=on;$('ai-ask').disabled=on;$('ai-stop').disabled=!on;$('ai-model').disabled=on;$('ai-effort').disabled=on;}
async function aiAsk(){if(aiIsGPT()&&!aiGPTReady){await aiLoadStatus(true);return;}const raw=$('ai-question').value.trim(),type=$('ai-report').value;
  const question=reportQuestion(type,raw);
  if(question.length>4000){$('ai-progress').textContent='공통 양식을 포함해 4,000자를 넘었습니다. 추가 요청을 '+(question.length-4000)+'자 줄이거나 자유 질문을 선택하세요.';return;}
  if(!question){$('ai-progress').textContent='질문을 입력해 주세요.';return;}if(!selectedProfileId){$('ai-progress').textContent='저장 파일을 먼저 선택해 주세요.';return;}
  aiText='';aiRender('');aiBusy(true);$('ai-progress').textContent=aiImages.length?`AI를 시작하는 중입니다(이미지 ${aiImages.length}장).`:'AI를 시작하는 중입니다.';aiController=new AbortController();const started=Date.now();let finished=false,savedId=null,okDone=false,webSearches=0;
  try{const response=await fetch('/api/ai/ask',{method:'POST',headers:{'X-FM27-Action':'ai','Content-Type':'application/json'},body:JSON.stringify({question,model:$('ai-model').value,effort:$('ai-effort').value,profileId:selectedProfileId,followUpId:aiFollowUpId,webSearch:$('ai-web').checked===true,images:aiImages.map(i=>({mediaType:i.mediaType,data:i.data}))}),signal:aiController.signal});
    if(!response.ok){let message='AI 분석을 시작하지 못했습니다.';try{message=(await response.json()).error||message;}catch{}throw new Error(message);}
    const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
    for(;;){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);if(!line.trim())continue;let e;try{e=JSON.parse(line);}catch{continue;}
      if(e.type==='text'){aiText+=e.text;aiSchedule();$('ai-progress').textContent='답을 작성하는 중입니다.';}
      else if(e.type==='tool'){$('ai-progress').textContent=e.name==='WebSearch'?`웹 검색 중${e.input?.query?': '+String(e.input.query).slice(0,120):''}`:`자료 조회: ${aiToolNames[e.name]||e.name}`;if(e.name==='WebSearch')webSearches++;if(aiText&&!aiText.endsWith('\n\n'))aiText+='\n\n';}
      else if(e.type==='done'){finished=true;savedId=e.historyId||null;okDone=!e.isError;$('ai-progress').textContent=e.isError?('오류: '+(e.message||'알 수 없음')):`완료 · ${Math.round((e.durationMs||Date.now()-started)/1000)}초${webSearches?` · 웹 검색 ${webSearches}회`:''}`;if(aiIsGPT()&&Number.isFinite(e.tokens?.input)&&Number.isFinite(e.tokens?.output))$('ai-progress').textContent+=' · 이번 분석 입력 '+e.tokens.input.toLocaleString()+' / 출력 '+e.tokens.output.toLocaleString()+' 토큰';}
      else if(e.type==='usage'){aiShowUsage(e.usage);}
      else if(e.type==='error'){finished=true;savedId=e.historyId||null;$('ai-progress').textContent=e.message;}}}
    if(!finished)$('ai-progress').textContent='연결이 끊겼습니다.';}
  catch(e){$('ai-progress').textContent=e.name==='AbortError'?'중단했습니다.':e.message;}
  finally{aiRender(aiText);aiController=null;if(savedId){aiImages.forEach(aiDropPreview);aiImages=[];aiRenderImages();}const asked=okDone&&!!savedId&&aiAsksQuestion(aiText);if((aiFollowUpId||asked)&&savedId){aiFollowUpId=savedId;reportSelect('free');$('ai-question').value='';}aiBusy(false);if(aiIsGPT())aiLoadGPTUsage();await aiLoadHistory(savedId);aiFollowUpNote(asked);if(asked&&$('ai-question').focus)$('ai-question').focus();}}
// 0.47.6: the AI sometimes ends with a question (which player, which match). Then the next question continues that answer.
function aiAsksQuestion(text){const lines=String(text||'').split('\n').map(l=>l.replace(/[*_`>#\s]+$/,'').trim()).filter(Boolean);return lines.length>0&&/[?？]$/.test(lines[lines.length-1]);}
const aiUsageNames={five_hour:'5시간',seven_day:'주간',seven_day_opus:'주간(Opus)',seven_day_sonnet:'주간(Sonnet)'};
function aiUsageTime(sec){if(!sec)return '';const d=new Date(sec*1000),now=new Date(),p=n=>String(n).padStart(2,'0');const hm=`${p(d.getHours())}:${p(d.getMinutes())}`;return d.toDateString()===now.toDateString()?hm:`${d.getMonth()+1}/${d.getDate()} ${hm}`;}
function aiUsageText(u){if(!u||!u.windows)return '';const order=['five_hour','seven_day'];const names=Object.keys(u.windows).sort((x,y)=>(order.indexOf(x)<0?9:order.indexOf(x))-(order.indexOf(y)<0?9:order.indexOf(y)));
  const parts=names.map(n=>{const w=u.windows[n]||{};const pct=typeof w.utilization==='number'?`${Math.round(w.utilization*100)}%`:'?';const reset=w.resetsAt?` (초기화 ${aiUsageTime(w.resetsAt)})`:'';const limited=w.status&&w.status!=='allowed'?' · 제한됨':'';return `${aiUsageNames[n]||n} ${pct}${reset}${limited}`;});
  return `Claude 사용량: ${parts.join(' · ')} — ${aiUsageTime(u.capturedAt)} 분석 때 받은 값`;}
function aiShowUsage(u){const el=$('ai-usage');const text=aiUsageText(u);if(!text){el.hidden=true;return;}el.textContent=text;el.hidden=false;const limited=Object.values(u.windows).some(w=>w&&w.status&&w.status!=='allowed');el.className='ai-usage '+(limited?'notice error':'muted');}
async function aiLoadUsage(){if(aiIsGPT())return;try{const r=await request('/api/ai/usage');if(aiIsGPT())return;if(r.usage)aiShowUsage(r.usage);else{$('ai-usage').textContent='Claude 사용량: 아직 없음 — AI 분석을 한 번 실행하면 표시됩니다.';$('ai-usage').hidden=false;}}catch(e){}}
$('ai-ask').addEventListener('click',()=>{aiAsk();});
$('ai-stop').addEventListener('click',()=>{if(aiController)aiController.abort();});
$('ai-provider').addEventListener('change',aiSelectProvider);
$('ai-model').addEventListener('change',()=>{aiLevels($('ai-effort').value);aiPreference('model',$('ai-model').value);aiPreference('level',$('ai-effort').value);});
$('ai-effort').addEventListener('change',()=>aiPreference('level',$('ai-effort').value));
$('ai-refresh').addEventListener('click',()=>{aiLoadStatus(true);});
for(const b of document.querySelectorAll?document.querySelectorAll('.ai-presets button'):[])b.addEventListener('click',()=>{if(aiController)return;reportSelect('auto');$('ai-question').value=b.dataset.q;});

function openPlayer(uid){const player=playersInView.find(p=>p.personUid===uid);if(!player)return;$('player-picker').hidden=false;$('player-select').value=uid;renderDetails(player);const d=$('player-dialog');if(d.showModal&&!d.open)d.showModal();}
$('player-dialog-close').addEventListener('click',()=>{const d=$('player-dialog');if(d.close)d.close();});
$('player-dialog').addEventListener('click',e=>{const d=$('player-dialog');if(e.target===d&&d.close)d.close();});
showTab('roster');reload().catch(error=>{renderRoster(null);archiveNotice(error.message,'error');});

// 0.28 transfers: stored own-club transfers (merged over every capture), grouped by the June 15 season boundary.
const transferSeason=s=>s?`${s.slice(0,4)}/${s.slice(5)} 시즌 (추정)`:'—';
function transferFee(t){
  if(t.loanRaw!=null)return '임대';
  if(!t.fee&&!t.feeThird)return t.otherClubUid?'0원':'자유 계약';
  return krw(t.fee)+(t.feeThird>t.fee?` (${krw(t.feeThird)})`:'');
}
function transferRaw(t){return '£'+t.fee.toLocaleString('ko-KR')+(t.feeThird!==t.fee?` / £${t.feeThird.toLocaleString('ko-KR')}`:'')+(t.loanRaw!=null?` · 임대 바이트 ${t.loanRaw}`:'');}
function renderTransfers(){
  const season=$('transfer-season').value,items=(transferData?.items||[]).filter(x=>x.season===season);
  for(const [dir,rowsId,titleId,label] of [['in','transfer-in-rows','transfer-in-title','영입'],['out','transfer-out-rows','transfer-out-title','방출']]){
    const rows=items.filter(x=>x.transfer.direction===dir);$(rowsId).replaceChildren();
    const total=rows.reduce((s,x)=>s+(x.transfer.loanRaw==null?x.transfer.fee:0),0);
    $(titleId).textContent=`${label} ${rows.length}건 · ${krw(total)}`;
    for(const x of rows){const t=x.transfer,tr=document.createElement('tr');
      for(const v of [t.date,t.name||'이름 미확인',t.otherClubName||(t.otherClubUid?'미확인':'소속 없음'),transferFee(t),transferRaw(t)]){const td=document.createElement('td');td.textContent=String(v);tr.append(td);}
      $(rowsId).append(tr);}
  }
  const internal=items.filter(x=>x.transfer.direction==='internal').length;
  $('transfer-summary').hidden=!transferData;$('transfer-summary').textContent=transferData?`${transferSeason(season)} · 저장 이적 ${items.length}건${internal?` (구단 내 이동 ${internal}건 제외)`:''} · 마지막 수집 ${transferData.latestCapturedAtUtc?time(transferData.latestCapturedAtUtc):'—'} · 게임 날짜 ${transferData.gameDate||'—'}`:'';
}
async function loadTransfers(id,generation){
  transferData=null;$('transfer-season').replaceChildren();$('transfer-season').disabled=true;$('transfer-message').textContent='저장된 이적 기록이 없습니다. 이적 기록 수집을 눌러 주세요.';renderTransfers();if(!id)return;
  try{
    const response=await fetch('/api/transfers/'+encodeURIComponent(id)),body=await response.json();
    if(generation!==viewGeneration||id!==selectedProfileId)return;
    if(response.status===404)return;if(!response.ok)throw new Error(body.error||'이적 기록 조회 실패');
    if(body.profileId!==id)throw new Error('선택한 파일과 이적 기록이 다릅니다.');
    transferData=body;const seasons=[...new Set(body.items.map(x=>x.season))].sort().reverse();
    for(const s of seasons){const o=document.createElement('option');o.value=s;o.textContent=transferSeason(s);$('transfer-season').append(o);}
    $('transfer-season').value=seasons[0]||'';$('transfer-season').disabled=busy||!seasons.length;
    $('transfer-message').textContent=body.history.length?`수집 ${body.history.length}회 · 저장 이적 ${body.items.length}건`:'저장된 이적 기록이 없습니다. 이적 기록 수집을 눌러 주세요.';
    renderTransfers();
  }catch(e){if(generation===viewGeneration&&id===selectedProfileId)$('transfer-message').textContent='이적 기록을 불러오지 못했습니다: '+e.message;}
}
// 0.55.0 club info: finances, attendance and facilities of our club and the clubs of our league.
var clubData=null,clubShown=null,clubSort=['reputation',true];
const clubMoney=v=>v==null?'미확인':(v<0?'−'+krw(-v):krw(v)),clubCount=v=>v==null?'미확인':v.toLocaleString('ko-KR');
const clubColumns=[['구단','name'],['평판','reputation',clubCount],['잔고','balance',clubMoney],['이적 예산','transferBudget',clubMoney],['주급 예산','wageBudget',clubMoney],['급료 총액','payroll',clubMoney],['평균 관중','averageAttendance',clubCount],['수용 인원','capacity',clubCount],['훈련','trainingFacilities',clubCount],['유소년 시설','youthFacilities',clubCount],['유소년 영입망','youthRecruitment',clubCount],['유소년 코칭','youthCoaching',clubCount],['기업','corporateFacilities',clubCount]];
function clubRow(box,label,text,level){const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=text;if(level>=15)dd.className='good';div.append(dt);div.append(dd);box.append(div);}
function renderClub(){
  const own=clubData?.clubs.find(c=>c.own),c=clubData?.clubs.find(x=>x.teamUid===clubShown)||own;$('club-body').hidden=!c;$('club-title').textContent=c?c.name:'구단 정보';if(!c)return;
  $('club-own').hidden=c.own;
  for(const id of ['club-finance','club-crowd','club-facilities','club-head','club-rows','club-history'])$(id).replaceChildren();
  const left=c.wageBudget-c.payroll,f=$('club-finance');
  for(const [l,v] of [['잔고',clubMoney(c.balance)],['이적 예산',clubMoney(c.transferBudget)],['이적자금 (시즌)',clubMoney(c.seasonTransferFunds)],['다음 시즌 이적 예산',clubMoney(c.nextSeasonTransferBudget)],['주급 예산',clubMoney(c.wageBudget)+' / 주'],['현재 급료 총액',clubMoney(c.payroll)+' / 주'+(c.wageBudget>0?` (${Math.round(c.payroll/c.wageBudget*100)}%)`:'')],['남은 주급 예산',clubMoney(left)+' / 주'],['최대 허용 급료',clubMoney(c.maxWage)+' / 주'],['경기 입장권',Math.round(c.ticketPrice*krwPerGbp).toLocaleString('ko-KR')+'원'],['평균 입장권',Math.round(c.averageTicketPrice*krwPerGbp).toLocaleString('ko-KR')+'원']])clubRow(f,l,v);
  const rank=[...clubData.clubs].sort((a,b)=>b.reputation-a.reputation).indexOf(c)+1;
  for(const [l,v] of [['평판',clubCount(c.reputation)+(clubData.clubs.length>1?` (리그 ${rank}위)`:'')],['평균 관중',clubCount(c.averageAttendance)],['최소 관중',clubCount(c.minAttendance)],['최대 관중',clubCount(c.maxAttendance)],['시즌권 보유자',clubCount(c.seasonTickets)],['경기장 수용 인원',clubCount(c.capacity)]])clubRow($('club-crowd'),l,v);
  for(const [l,v] of [['훈련 시설',c.trainingFacilities],['유소년 시설',c.youthFacilities],['유소년 영입망',c.youthRecruitment],['유소년 코칭',c.youthCoaching],['기업 시설',c.corporateFacilities]])clubRow($('club-facilities'),l,clubCount(v),v);
  $('club-league-title').textContent=(clubData.league||'리그')+' 구단 비교';
  const [key,desc]=clubSort;
  for(const [label,k] of clubColumns){const th=document.createElement('th');th.className='sortable';th.textContent=label+(k===key?(desc?' ▼':' ▲'):'');th.addEventListener('click',()=>{clubSort=[k,clubSort[0]===k?!clubSort[1]:k!=='name'];renderClub();});$('club-head').append(th);}
  const order=[...clubData.clubs].sort((a,b)=>{const x=a[key],y=b[key];if(x==null||y==null)return (x==null)-(y==null);const d=typeof x==='string'?x.localeCompare(y,'ko'):x-y;return desc?-d:d;});
  for(const x of order){const tr=document.createElement('tr');tr.className='clickable'+(x.own?' own-club':'');tr.tabIndex=0;const open=()=>{clubShown=x.teamUid;renderClub();};tr.addEventListener('click',open);tr.addEventListener('keydown',e=>{if(e.key==='Enter')open();});
    for(const [,k,format] of clubColumns){const td=document.createElement('td');td.textContent=format?format(x[k]):x[k];tr.append(td);}$('club-rows').append(tr);}
  for(const h of clubData.history){const tr=document.createElement('tr'),y=h.club;for(const v of [h.gameDate,clubMoney(y.balance),clubMoney(y.transferBudget),clubMoney(y.payroll),clubMoney(y.wageBudget),clubCount(y.reputation),clubCount(y.averageAttendance)]){const td=document.createElement('td');td.textContent=v;tr.append(td);}$('club-history').append(tr);}
}
async function loadClub(id,generation){
  clubData=clubShown=null;renderClub();$('club-message').textContent='저장된 구단 정보가 없습니다. 구단 정보 수집을 눌러 주세요.';if(!id)return;
  try{const response=await fetch('/api/clubs/'+encodeURIComponent(id)),body=await response.json();if(generation!==viewGeneration||id!==selectedProfileId||response.status===404)return;
    if(!response.ok)throw new Error(body.error||'조회 실패');if(body.profileId!==id)throw new Error('선택한 파일과 자료가 다릅니다.');
    clubData=body;$('club-message').textContent=`게임 날짜 ${body.gameDate} · 수집 ${time(body.capturedAtUtc)} · 저장 ${body.history.length}일${body.unreadable?` · 읽지 못한 구단 ${body.unreadable}개`:''}`;renderClub();
  }catch(e){if(generation===viewGeneration&&id===selectedProfileId)$('club-message').textContent='구단 정보를 불러오지 못했습니다: '+e.message;}
}
$('club-own').addEventListener('click',()=>{clubShown=null;renderClub();});
$('club-collect').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;$('club-message').textContent='게임의 구단 정보를 읽고 저장합니다.';
  try{const result=await request('/api/clubs/collect',{method:'POST',headers:{'X-FM27-Action':'collect'}});await reload(result.profileId);}
  catch(e){try{await reload();}catch{}$('club-message').textContent=e.message;}
  finally{controls(false);}
});
$('transfer-season').addEventListener('change',renderTransfers);
$('transfers').addEventListener('click',async()=>{
  if(busy)return;controls(true);++viewGeneration;$('transfer-message').textContent='게임의 이적 기록을 읽고 저장합니다.';
  try{const result=await request('/api/transfers/collect',{method:'POST',headers:{'X-FM27-Action':'collect'}});await reload(result.profileId);$('transfer-message').textContent=result.message+' · '+$('transfer-message').textContent;}
  catch(e){try{await reload();}catch{}$('transfer-message').textContent=e.message;}
  finally{controls(false);}
});
const aiStatusLabels={done:'완료',error:'오류',stopped:'중단'},aiModelLabels={codex:'GPT',sonnet:'Sonnet',opus:'Opus',haiku:'Haiku',fable:'Fable'},aiEffortLabels={low:'낮음',medium:'중간',high:'높음',xhigh:'매우 높음',max:'최대',ultra:'Ultra',persistent:'Persistent'};
function aiWhen(utc){const d=new Date(utc);if(isNaN(d))return utc;const p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;}
try{$('ai-provider').value=localStorage.getItem('fm27.ai.provider')==='gpt'?'gpt':'claude';}catch{$('ai-provider').value='claude';}
aiModels(aiPreference('model'),aiPreference('level'));
function aiHistoryLabel(h){const q=reportLabel(h.question);return `${h.parentId?'↳ ':''}${aiWhen(h.askedAtUtc)} · ${q} · ${aiModelName(h.model)}/${aiEffortLabels[h.effort]||h.effort}${h.status==='done'?'':' · '+(aiStatusLabels[h.status]||h.status)}`;}
async function aiLoadHistory(select){const profile=selectedProfileId;const box=$('ai-history');
  if(!profile){aiHistoryItems=[];box.replaceChildren();const o=document.createElement('option');o.value='';o.textContent='저장 파일을 먼저 선택해 주세요';box.append(o);box.disabled=true;$('ai-history-delete').disabled=true;return;}
  try{const r=await request('/api/ai/history/'+encodeURIComponent(profile));if(profile!==selectedProfileId)return;aiHistoryItems=r.items||[];}catch(e){aiHistoryItems=[];}
  box.replaceChildren();const first=document.createElement('option');first.value='';first.textContent=aiHistoryItems.length?`저장된 분석 ${aiHistoryItems.length}개 — 선택해서 보기`:'저장된 분석이 없습니다';box.append(first);
  for(const h of aiHistoryItems){const o=document.createElement('option');o.value=h.id;o.textContent=aiHistoryLabel(h);box.append(o);}
  box.value=select&&aiHistoryItems.some(h=>h.id===select)?select:'';box.disabled=!!aiController||!aiHistoryItems.length;$('ai-history-delete').disabled=!!aiController||!box.value;$('ai-followup').disabled=!!aiController||!box.value;if(aiFollowUpId&&!aiHistoryItems.some(h=>h.id===aiFollowUpId))aiFollowUpId=null;aiFollowUpNote();}
async function aiShowHistory(id){$('ai-history-delete').disabled=!id||!!aiController;$('ai-followup').disabled=!id||!!aiController;if(!id||!selectedProfileId)return;
  try{const h=await request('/api/ai/history/'+encodeURIComponent(selectedProfileId)+'/'+encodeURIComponent(id));aiText=h.answer||'';aiRender(aiText);const saved=reportRead(h.question);reportSelect(saved.key);$('ai-question').value=saved.q;
    $('ai-progress').textContent=`저장된 분석 · ${aiWhen(h.askedAtUtc)} · ${aiModelName(h.model)}/${aiEffortLabels[h.effort]||h.effort} · ${aiStatusLabels[h.status]||h.status}${h.durationMs?` · ${Math.round(h.durationMs/1000)}초`:''}${h.parentId?' · 이어진 질문':''}${h.imageCount?` · 이미지 ${h.imageCount}장(저장 안 함)`:''}${(h.tools||[]).filter(t=>t==='WebSearch').length?` · 웹 검색 ${h.tools.filter(t=>t==='WebSearch').length}회`:''}${h.message?' · '+h.message:''}`;}
  catch(e){$('ai-progress').textContent=e.message;}}
$('ai-history').addEventListener('change',()=>{aiShowHistory($('ai-history').value);});
$('ai-history-delete').addEventListener('click',async()=>{const id=$('ai-history').value;if(!id||!selectedProfileId)return;if(typeof confirm==='function'&&!confirm('선택한 저장 분석을 삭제할까요? 되돌릴 수 없습니다.'))return;
  try{await request('/api/ai/history/'+encodeURIComponent(selectedProfileId)+'/'+encodeURIComponent(id)+'/delete',{method:'POST',headers:{'X-FM27-Action':'ai'}});aiText='';aiRender('');$('ai-progress').textContent='저장된 분석을 삭제했습니다.';}
  catch(e){$('ai-progress').textContent=e.message;}finally{aiLoadHistory();}});

// 0.33: the tactic read right after the match (automatic collection), linked by game day. In-match changes may be missing.
let matchTacticData=null;
async function loadMatchTactic(id,match,generation){matchTacticData=null;renderMatchTactic(match);if(!match||match.matchId==null)return;
  try{const body=await request('/api/matches/'+encodeURIComponent(id)+'/tactic/'+match.matchId);if(generation!==viewGeneration||id!==selectedProfileId||matchData?.match?.matchId!==match.matchId)return;matchTacticData=body;}
  catch(e){matchTacticData={error:e.absent?null:e.message};}
  renderMatchTactic(match);}
function matchTacticRank(s){const family=s.positionMask&65535,side=s.positionMask&3145728;const n={1:0,16:10,4:20,8:21,32:20,64:21,128:30,1024:40,256:50,512:52,2048:60,4096:62,8192:60,16384:70}[family]??90;return n+(side===2097152?0:side===1048576?2:1);}
function renderMatchTactic(match){
  for(const id of ['match-tactic-ip','match-tactic-oop','match-tactic-instructions'])$(id).replaceChildren();
  $('match-tactic').hidden=!match;$('match-tactic-body').hidden=true;$('match-tactic-instructions-box').hidden=true;if(!match)return;
  if(!matchTacticData){$('match-tactic-summary').textContent='전술을 불러오는 중입니다.';return;}
  const data=matchTacticData.tactics?.tactics;
  if(!data){$('match-tactic-summary').textContent=matchTacticData.error||'이 경기 직후 수집한 전술이 없습니다. 0.33부터 우리 경기가 끝나면 자동 수집이 전술도 함께 저장합니다.';return;}
  const t=data.records.find(r=>r.index===data.selectedIndex);if(!t){$('match-tactic-summary').textContent='선택 전술을 찾지 못했습니다.';return;}
  const stored=matchTacticData.tactics;
  $('match-tactic-summary').textContent=`${t.name} · 성향 ${mentalityText(t.mentality)} · ${matchTacticData.basis==='AFTER_MATCH_NEXT_GAME_DAY'?`경기 다음 날 수집(게임 날짜 ${stored.gameDate||'미확인'}, 경기 당일 수집 실패) · 경기 뒤 전술을 바꿨다면 다를 수 있습니다`:`경기 직후 수집(게임 날짜 ${stored.gameDate||'미확인'})`} · 경기 중 바꾼 전술·지침은 반영되지 않을 수 있습니다.`;
  const roleView=stored.roleViews?.find(v=>v.index===t.index&&v.sourceRecordSha256===t.rawSha256);
  const lineup=data.lineup,starters=new Map((lineup?.players||[]).filter(p=>p.kind==='starter').map(p=>[p.inPossessionSlot,p]));
  const pairing=t.rawHex&&t.rawHex.length>=2*0x7A7?Array.from({length:11},(_,i)=>parseInt(t.rawHex.substr(2*(0x79C+i),2),16)):null;
  const pairingValid=!!pairing&&[...pairing].sort((a,b)=>a-b).every((v,i)=>v===i);
  for(const [phase,key,id] of [['IP','inPossession','match-tactic-ip'],['OOP','outOfPossession','match-tactic-oop']])
    for(const s of [...t[key]].sort((a,b)=>matchTacticRank(a)-matchTacticRank(b)||a.index-b.index)){
      const v=roleView?.[key]?.find(x=>x.index===s.index&&x.positionMask===s.positionMask&&x.roleRaw===s.roleRaw);
      const p=starters.get(phase==='OOP'&&pairingValid?pairing.indexOf(s.index):s.index);
      const tr=document.createElement('tr');for(const text of [s.position,v?.status==='SCREEN_CORROBORATED_VALUE'?v.role:'미확인',p?(p.name||'이름 미확인')+(phase==='OOP'&&!pairingValid?' *':''):'—']){const td=document.createElement('td');td.textContent=text;tr.append(td);}$(id).append(tr);}
  $('match-tactic-body').hidden=false;
  const iv=stored.instructionViews?.find(v=>v.index===t.index&&v.sourceRecordSha256===t.rawSha256);
  if(iv?.items?.length){for(const x of iv.items){const dt=document.createElement('dt');dt.textContent=`${x.phase==='IP'?'공 소유':'공 미소유'} · ${x.label||x.key}`;const dd=document.createElement('dd');dd.textContent=x.status==='SCREEN_CORROBORATED_VALUE'&&x.value?x.value:'미확인';$('match-tactic-instructions').append(dt);$('match-tactic-instructions').append(dd);}$('match-tactic-instructions-box').hidden=false;}
}
// 0.34 follow-up: the next question continues the chosen saved analysis (and the ones it continued, up to 6 turns).
function aiFollowUpNote(asked){const h=aiHistoryItems.find(x=>x.id===aiFollowUpId);$('ai-followup-note').hidden=!h;if(h)$('ai-followup-text').textContent=asked?'AI가 질문했습니다. 질문 칸에 답을 입력하고 \'이어서 분석\'을 누르면 이 대화에 이어서 답합니다.':`이어서 질문 중: "${reportLabel(h.question)}" (${aiWhen(h.askedAtUtc)})의 대화에 이어서 답합니다.`;$('ai-ask').textContent=h?'이어서 분석':'분석';}
$('ai-followup').addEventListener('click',()=>{const id=$('ai-history').value;if(!id)return;aiFollowUpId=id;reportSelect('free');$('ai-question').value='';aiFollowUpNote();if($('ai-question').focus)$('ai-question').focus();});
$('ai-followup-clear').addEventListener('click',()=>{aiFollowUpId=null;reportSelect('auto');aiFollowUpNote();});
// 0.35: season picker on the squad tab. Every capture is kept; a season shows its last stored capture (same source as the player season stats).
function fillRosterSeasons(){const box=$('roster-season'),keep=box.value;box.replaceChildren();const latest=document.createElement('option');latest.value='';latest.textContent='최신 수집본';box.append(latest);
  for(const x of seasonArchives){const o=document.createElement('option');o.value=x.season;o.textContent=`${x.season} 시즌 (게임 날짜 ${x.roster?.gameDate||'—'})`;box.append(o);}
  box.value=seasonArchives.some(x=>x.season===keep)?keep:'';box.disabled=!seasonArchives.length;renderRosterSeason();}
function renderRosterSeason(){const season=$('roster-season').value,archive=seasonArchives.find(x=>x.season===season);
  if(!latestRoster){renderRoster(null);showFresh();return;}
  renderRoster(archive?{...latestRoster,roster:archive.roster,seasonView:archive.season}:latestRoster);showFresh();}
$('roster-season').addEventListener('change',renderRosterSeason);
// 0.36: screenshots for the next question (max 4, 5 MB each, PNG/JPEG/WebP). Sent with the question only; cleared after a finished run.
let aiImages=[];const aiImageTypes=['image/png','image/jpeg','image/webp'],aiMaxImages=4,aiMaxImageBytes=5*1024*1024;
function aiRenderImages(){const box=$('ai-images');box.replaceChildren();
  aiImages.forEach((img,i)=>{const f=document.createElement('figure'),pic=document.createElement('img'),x=document.createElement('button');pic.src=img.preview||'';pic.alt=img.name;x.type='button';x.className='secondary';x.textContent='×';x.title='이미지 빼기';x.addEventListener('click',()=>{if(aiController)return;aiDropPreview(aiImages.splice(i,1)[0]);aiRenderImages();});f.append(pic);f.append(x);box.append(f);});
  $('ai-image-note').textContent=aiImages.length?`이미지 ${aiImages.length}/${aiMaxImages}장 · 질문과 함께 보내고 저장하지 않음`:'이미지 최대 4장 · 1장 5MB 이하 · PNG·JPG·WebP · 저장하지 않음';}
function aiDropPreview(img){try{if(img?.preview&&typeof URL!=='undefined'&&URL.revokeObjectURL)URL.revokeObjectURL(img.preview);}catch{}}
function aiReadImage(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(r.error);r.readAsDataURL(file);});}
async function aiAddImages(files){const problems=[];
  for(const file of files){
    if(aiImages.length>=aiMaxImages){problems.push(`이미지는 ${aiMaxImages}장까지 넣을 수 있습니다.`);break;}
    if(!aiImageTypes.includes(file.type)){problems.push(`${file.name||'이미지'}: PNG·JPG·WebP만 넣을 수 있습니다.`);continue;}
    if(file.size>aiMaxImageBytes){problems.push(`${file.name||'이미지'}: 5MB를 넘습니다.`);continue;}
    try{const data=await aiReadImage(file);aiImages.push({name:file.name||'붙여 넣은 이미지',mediaType:file.type,data,preview:typeof URL!=='undefined'&&URL.createObjectURL?URL.createObjectURL(file):''});}catch{problems.push(`${file.name||'이미지'}: 읽지 못했습니다.`);}
  }
  aiRenderImages();if(problems.length)$('ai-progress').textContent=problems.join(' ');}
$('ai-image-add').addEventListener('click',()=>{if(!aiController)$('ai-image-file').click();});
$('ai-image-file').addEventListener('change',async()=>{const files=[...($('ai-image-file').files||[])];$('ai-image-file').value='';await aiAddImages(files);});
$('ai-question').addEventListener('paste',async e=>{if(aiController)return;const files=[...(e.clipboardData?.items||[])].filter(i=>i.kind==='file').map(i=>i.getAsFile()).filter(Boolean);if(!files.length)return;e.preventDefault();await aiAddImages(files);});

// 0.42: live match tab. Data comes from the FM27LiveMatchBridge plugin through /api/live (no game read).
const liveLabels=[['TotalPossession','점유율',v=>v+'%'],['ExpectedGoals','xG',v=>v.toFixed(2)],['TotalShots','슈팅'],['ShotsOnTarget','유효 슈팅'],['ChancesCreated','결정적 찬스'],['ShotHitWoodwork','골대 맞힘'],['ShotsBlockedDefending','슈팅 차단(수비)'],['PassAttempts','패스 시도'],['PassCompleted','패스 성공'],['PassCompletionPercentage','패스 성공률',v=>v+'%'],['ProgressivePasses','전진 패스'],['CrossAttempts','크로스 시도'],['CrossesCompleted','크로스 성공'],['CrossCompletionPercentage','크로스 성공률',v=>v+'%'],['TackleAttempts','태클 시도'],['TackleCompleted','태클 성공'],['OppositionPassesPerDefensiveAction','PPDA(낮을수록 강한 압박)',v=>v.toFixed(1)],['DistanceRan','뛴 거리',v=>v+'km'],['Corners','코너킥'],['FoulsMade','파울'],['YellowCards','경고'],['RedCards','퇴장'],['AverageRatingFloat','평균 평점',v=>v.toFixed(2)]];
const livePeriods={FirstHalf:'전반',SecondHalf:'후반',ExtraTimeFirstHalf:'연장 전반',ExtraTimeSecondHalf:'연장 후반',Penalties:'승부차기',PenaltyShootout:'승부차기',HalfTime:'하프타임',FullTime:'경기 종료'};
let liveTimer=null,liveSeq=0,liveChoice='',liveSeason='';
function liveActive(on){if(liveTimer){clearInterval(liveTimer);liveTimer=null;}if(!on)liveNowStop();if(on){loadLive();liveTimer=setInterval(loadLive,5000);}}
const liveOwn=t=>t&&t.own?'&own='+t.own:'';
const liveProf=t=>t&&t.profile?'&profile='+encodeURIComponent(t.profile):'';
function liveTeams(m){
  const onDate=fixtureData?.profileId===selectedProfileId?fixtureData.schedule.fixtures.filter(x=>x.date===m.date):[];
  let f=onDate[0]||null;
  const own=latestRoster?.roster?.clubName||'우리 팀';
  // 0.48.8: club names from the game's commentary pick the fixture; a stale fixture on the same date (4/1 아스날 vs FA컵 브라이튼) is not used.
  const named=m.homeName&&m.homeName===own?m.awayName:m.awayName&&m.awayName===own?m.homeName:null;
  if(named){f=onDate.find(x=>x.opponentName===named||x.opponentShortName===named)||null;
    if(!f)return {home:m.homeName,away:m.awayName,own:m.homeName===own?'home':'away',note:'일정 갱신 전 경기 — 팀 이름은 게임 해설 기준',profile:selectedProfileId};}
  if(!f)return {home:'홈 (팀 '+m.homeTeamIndex+')',away:'원정 (팀 '+m.awayTeamIndex+')',note:'선택한 파일의 일정에서 이 날짜 경기를 찾지 못했습니다.',profile:selectedProfileId};
  const opp=f.opponentShortName||f.opponentName||'상대';
  return f.venue==='away'?{home:opp,away:own,own:'away',note:f.competitionShortName||'',profile:selectedProfileId}:{home:own,away:opp,own:'home',note:f.competitionShortName||'',profile:selectedProfileId};
}
// 0.59: whether the Analyzer is reading the player positions of the match being played.
function livePositionNote(p,current){
  const e=$('live-positions'),text=!p||!current||p.key!==current.key?'':p.status==='Recording'?`선수 위치 기록 중 · 경기 ${Math.floor(p.lastTick/240)}분까지 읽음`:
    p.status==='Done'?`선수 위치 저장 완료 · ${Math.round(p.frames/240)}분 분량`:p.status==='Unsupported'||p.status==='Error'?p.message||'':'';
  e.textContent=text;e.hidden=!text;
}
// 0.59: the match as it is on the game's screen, also between highlights. Every half second the new frames, played over the next half second.
let liveNow=null;const liveNowEvery=500;
function liveNowStop(){if(liveNow?.timer)clearTimeout(liveNow.timer);liveNow=null;$('live-now').hidden=true;$('live-last').hidden=false;}
function liveNowShow(m,on){
  if(!on||!liveTimer){if(liveNow)liveNowStop();return;}
  const last=m.samples[m.samples.length-1],info=new Map((m.players||[]).map(p=>[p.uid,p])),ahead=last?last.minute*60+last.second-last.matchSeconds:0;
  if(liveNow?.key===m.key){liveNow.info=info;liveNow.ahead=ahead;return;}
  if(liveNow)liveNowStop();liveNow={key:m.key,after:0,frames:[],at:0,span:liveNowEvery,info,ahead,timer:null,drawing:false};liveNowPoll(liveNow);
}
async function liveNowPoll(s){
  const asked=performance.now();
  try{const r=await fetch('/api/live/positions?after='+s.after),b=await r.json();if(liveNow!==s)return;if(r.ok&&b.key===s.key)liveNowTake(s,b,performance.now());}catch{}
  if(liveNow===s)s.timer=setTimeout(()=>liveNowPoll(s),Math.max(50,liveNowEvery-(performance.now()-asked)));
}
function liveNowTake(s,b,now){
  if(b.tick<s.after){s.after=Math.max(0,b.tick-1);s.frames=[];return;}   // the game shows a replay: follow it from there
  if(!b.frames.length)return;
  const shown=s.frames[s.frames.length-1];s.frames=shown?[shown,...b.frames]:b.frames;s.span=s.at?Math.min(1000,Math.max(200,now-s.at)):liveNowEvery;s.at=now;s.after=b.frames[b.frames.length-1].t;
  $('live-now').hidden=false;$('live-last').hidden=true;if(!s.drawing){s.drawing=true;requestAnimationFrame(t=>liveNowTick(s,t));}
}
function liveNowTick(s,now){
  if(liveNow!==s)return;const n=s.frames.length-1;if(n<0){s.drawing=false;return;}   // emptied by a step back: the next frames start it again
  const pos=Math.min(n,Math.max(0,(now-s.at)/s.span)*n);renderLiveNow(s,pos);
  if(pos>=n){s.drawing=false;return;}requestAnimationFrame(t=>liveNowTick(s,t));
}
// g: the ball was not read at this moment, it lies on the line between two moments it was (0.59.1).
const liveBallShade=f=>f.g?.4:1;
function renderLiveNow(s,pos){
  const i=Math.floor(pos),a=s.frames[i],b=s.frames[Math.min(i+1,s.frames.length-1)],p=$('live-now-pitch'),next=new Map(b.p.map(q=>[q[0],q]));
  // Farther than anyone runs in that time: a restart, not a way.
  const far=3*Math.max(1,b.t-a.t),k=pos-i,L=(x,y)=>Math.abs(y-x)>far?x:x+(y-x)*k;p.replaceChildren();livePitchLines(p);
  for(const q of a.p){const r=next.get(q[0])||q,cx=L(q[3],r[3])+52.5,cy=L(q[2],r[2])+34,who=s.info.get(q[0]),g=liveSvg('g',{});
    g.append(liveSvg('circle',{cx,cy,r:1.6,fill:q[1]===0?'#5aa9ff':'#ff9f5a',stroke:'#0b131b','stroke-width':.3}),liveSvg('text',{x:cx,y:cy+.8,fill:'#0b131b','font-size':2,'text-anchor':'middle','font-weight':700},who?.number!=null?String(who.number):''),liveSvg('title',{},who?.name||'선수'));p.append(g);}
  if(a.b){const e=b.b||a.b,W=(x,y)=>x+(y-x)*k;p.append(liveSvg('circle',{cx:W(a.b[2],e[2])+52.5,cy:W(a.b[0],e[0])+34,r:.8+Math.min(1.2,Math.max(0,W(a.b[1],e[1]))*.15),fill:'#ffffff','fill-opacity':W(liveBallShade(a),liveBallShade(b.b?b:a))}));}
  const c=Math.max(0,Math.floor((a.t-1)/4+s.ahead));$('live-now-time').textContent=`${Math.floor(c/60)}:${String(c%60).padStart(2,'0')}`+(a.b?'':' · 공 위치 없음');
}
// 0.51.0: records are stored per save and season; only the selected file's matches are listed, one season at a time.
async function loadLive(){
  const seq=++liveSeq,profile=selectedProfileId,own=profile?'?profile='+encodeURIComponent(profile):'';
  try{
    const r=await fetch('/api/live'+own),body=await r.json();if(seq!==liveSeq)return;if(!r.ok)throw new Error(body.error||'실시간 경기 기록을 불러오지 못했습니다.');
    const cur=body.current&&(!body.current.profileId||!profile||body.current.profileId===profile)?body.current:null;
    livePositionNote(body.positions,body.current);
    const other=body.current&&!cur?' · 지금 다른 세이브의 경기가 진행 중입니다(위에서 그 파일을 선택하면 보입니다).':'';
    const all=[...body.matches,...(body.unassigned||[]).filter(u=>!body.matches.some(m=>m.key===u.key))];
    const seasons=[...new Set(all.map(m=>m.season))].sort().reverse(),ss=$('live-season'),sel=$('live-select');
    ss.replaceChildren();for(const s of seasons){const o=document.createElement('option');o.value=s;o.textContent=`${s} (${all.filter(m=>m.season===s).length}경기)`;ss.append(o);}
    if(!all.length){sel.replaceChildren();$('live-body').hidden=true;$('live-status').textContent='이 세이브에 저장된 실시간 경기 기록이 없습니다. 플러그인을 설치하고 경기를 진행하면 여기에 표시됩니다.'+other;return;}
    const season=seasons.includes(liveSeason)?liveSeason:(all.find(m=>m.key===cur?.key)||all[0]).season,shown=all.filter(m=>m.season===season);ss.value=season;
    sel.replaceChildren();
    for(const m of shown){const t=liveTeams(m),o=document.createElement('option');o.value=m.key;o.textContent=`${m.date} ${t.home} ${m.homeGoals}-${m.awayGoals} ${t.away}${cur?.key===m.key?' · 진행 중':''}${m.profileId===null?' · 세이브 미확인':''}`;sel.append(o);}
    const want=shown.some(m=>m.key===liveChoice)?liveChoice:(shown.find(m=>m.key===cur?.key)||shown[0]).key;sel.value=want;
    let match=cur?.key===want?cur:null;
    if(!match){const r2=await fetch('/api/live/'+encodeURIComponent(want)+own),b2=await r2.json();if(seq!==liveSeq)return;if(!r2.ok)throw new Error(b2.error||'경기 기록을 불러오지 못했습니다.');match=b2;}
    renderLive(match,cur?.key===match.key);liveNowShow(match,cur?.key===match.key&&body.positions?.status==='Recording'&&body.positions.key===match.key);if(other)$('live-status').textContent+=other;
  }catch(e){if(seq===liveSeq)$('live-status').textContent=e.message;}
}
$('live-select').addEventListener('change',()=>{liveChoice=$('live-select').value;loadLive();});
$('live-season').addEventListener('change',()=>{liveSeason=$('live-season').value;liveChoice='';loadLive();});
function liveSvg(tag,attrs,text){const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!=null)e.textContent=text;return e;}
function renderLive(m,isLive){
  const last=m.samples[m.samples.length-1];if(!last){$('live-body').hidden=true;$('live-status').textContent='이 경기에는 아직 표본이 없습니다.';return;}
  const t=liveTeams(m);$('live-body').hidden=false;
  $('live-status').textContent=(isLive?'진행 중 · ':'')+`${m.samples.length}개 표본 · 마지막 수신 ${time(m.lastSeenAtUtc)}`+(t.note?' · '+t.note:'');
  $('live-home').textContent=t.home;$('live-away').textContent=t.away;$('live-goals').textContent=`${last.homeGoals} - ${last.awayGoals}`;
  $('live-clock').textContent=`${livePeriods[last.period]||last.period||''} ${last.minute}:${String(last.second).padStart(2,'0')}`+(last.injury>0?` (+${last.injury})`:'');
  $('live-stat-home').textContent=t.home;$('live-stat-away').textContent=t.away;
  const rows=[];for(const [key,label,fmt] of liveLabels){const h=last.home[key],a=last.away[key];if(h==null&&a==null)continue;
    const f=fmt||(v=>String(v)),tr=document.createElement('tr'),max=Math.max(h||0,a||0)||1,lowBetter=key==='OppositionPassesPerDefensiveAction'||key==='FoulsMade'||key==='YellowCards'||key==='RedCards';
    const cell=(v,away)=>{const td=document.createElement('td');if(v==null){td.textContent='—';return td;}const bar=document.createElement('span');bar.className='live-bar'+(away?' away':'');bar.style.width=Math.round(60*v/max)+'px';
      const txt=document.createTextNode(f(v));if(away){td.append(bar,txt);}else{td.append(txt,bar);}const other=away?h:a;if(other!=null&&v!==other&&((v>other)!==lowBetter))td.className='lead';return td;};
    const mid=document.createElement('td');mid.textContent=label;tr.append(cell(h,false),mid,cell(a,true));rows.push(tr);}
  $('live-stat-rows').replaceChildren(...rows);
  renderLiveChart(m.samples);renderLivePitch(m.samples);renderLiveShots(m,t);renderLiveSquad(m);loadLiveTimeline(m,t);
}
// 0.49.0 (plugin 1.5.0): own squad like the match screen's player list; latest values only.
function renderLiveSquad(m){
  const box=$('live-squad'),sq=m.squad;if(!sq||!sq.players?.length){box.hidden=true;return;}box.hidden=false;
  const names=new Map();for(const p of m.players||[])names.set(String(p.uid),p.name||p.shirtName||p.billboardName);
  for(const p of latestRoster?.roster?.players||[])names.set(String(p.personUid),p.name);
  $('live-squad-time').textContent=`(${livePeriods[sq.period]||sq.period||''} ${sq.minute}:${String(sq.second).padStart(2,'0')} 기준)`;
  // Plugin 1.5.3: slots 20+ are the bench list. Minutes from the on/off minutes (the game's MatchTime is the on minute for subs, 0 for starters).
  const group=p=>p.exitReason==='퇴장'?'퇴장':p.subbedOff?'교체 아웃':p.matchWasSubbedOn?'교체 출전':p.slot>=20||p.isSub?'벤치':'선발';
  const minutes=p=>{const g=group(p);if(g==='벤치')return null;const on=p.matchWasSubbedOn?(p.cameOnMinute||0):0,off=p.cameOffMinute>0?p.cameOffMinute:sq.minute;return Math.max(0,off-on);};
  const groups=['선발','교체 출전','교체 아웃','퇴장','벤치'].map(g=>[g,sq.players.filter(p=>group(p)===g)]);
  const counts=groups.filter(([,list])=>list.length).map(([label,list])=>label+' '+list.length+'명');
  $('live-squad-time').textContent+=' · '+counts.join(' · ');
  const rows=[];
  for(const [label,list] of groups){if(!list.length)continue;const head=document.createElement('tr'),th=document.createElement('td');th.colSpan=6;th.className='live-squad-group';th.textContent=label;head.append(th);rows.push(head);
    for(const p of list){const tr=document.createElement('tr');
      const change=(p.subbedOff && p.matchWasSubbedOn && p.cameOnMinute>0?' · '+p.cameOnMinute+'′ 투입':'')+
        (p.subbedOff?' · '+p.cameOffMinute+'′ '+(p.exitReason==='부상 이탈'?'부상 이탈':p.exitReason==='퇴장'?'퇴장':'아웃'):'')+
        (p.lastPitchMinute!=null?' · '+p.lastPitchMinute+'′ 관측':'');
      const marks=change+(p.goals>0?` · ${p.goals}골`:'')+(p.assists>0?` · ${p.assists}도움`:'')+(p.yellowCardedInMatch?' · 경고':'')+(p.redCardedInMatch?' · 퇴장':'')+(p.matchInjuryType>0?' · 부상':''),min=minutes(p);
      const cells=[p.squadNumber??'—',(names.get(String(p.uid))||'#'+(p.squadNumber??p.uid))+marks,p.positionLabel||(p.position!=null?'코드 '+p.position:p.isGoalkeeper?'GK':'—'),
        p.condition==null?'—':Math.round(p.condition)+'%',p.matchRating>0?Number(p.matchRating).toFixed(2):'—',min==null?'—':min+"'"];
      cells.forEach((v,i)=>{const td=document.createElement('td');td.textContent=String(v);if(i===3&&p.condition!=null)td.className=p.condition>=85?'cond-good':p.condition>=70?'cond-mid':'cond-low';tr.append(td);});
      rows.push(tr);}}
  $('live-squad-rows').replaceChildren(...rows);
}
// 0.46: timeline (plugin 1.2.0 commentary events + 10-minute flow), built by the analyzer; newest first.
const liveTlTabs={all:null,goal:['goal','card'],sub:['sub','injury'],tactic:['tactic'],shot:['shot'],flow:['flow']},liveTlLabels={goal:'골',card:'카드',sub:'교체',injury:'부상',tactic:'전술',shot:'슈팅',flow:'흐름'};
let liveTlCat='all',liveTlItems=[],liveTlSeq=0,liveTlScenes=[];
const liveTlScene=i=>i.category==='flow'?null:liveTlScenes.find(s=>i.order>=s.startTs-4&&i.order<=s.endTs+4);
async function loadLiveTimeline(m,t){
  const seq=++liveTlSeq;
  const box=$('live-timeline');if(!m.events&&!m.tactics){box.hidden=true;$('live-brief').hidden=true;liveTlItems=[];return;}
  try{const r=await fetch(`/api/live/${encodeURIComponent(m.key)}/timeline?home=${encodeURIComponent(t.home)}&away=${encodeURIComponent(t.away)}${liveProf(t)}${liveOwn(t)}`),b=await r.json();if(seq!==liveTlSeq)return;
    if(!r.ok)throw new Error(b.error||'타임라인을 불러오지 못했습니다.');liveTlItems=b.items||[];liveTlScenes=b.scenes||[];box.hidden=false;renderLiveBrief(b.brief);renderLiveTactics(b.tactics||[],t);renderLiveTimeline();loadLiveScenes(m,t);}
  catch(e){if(seq===liveTlSeq){box.hidden=false;liveTlItems=[];renderLiveBrief(null);renderLiveTactics([],t);$('live-tl-list').replaceChildren(liveTlEmpty(e.message));}}
}
// 0.57: rule-based match summary from the analyzer (no AI).
function renderLiveBrief(b){
  $('live-brief').hidden=!b;if(!b)return;$('live-brief-head').textContent=b.headline;
  $('live-brief-lines').replaceChildren(...b.lines.map(x=>{const li=document.createElement('li');li.textContent=x;return li;}));
  $('live-brief-segments').replaceChildren(...b.segments.map(x=>{const tr=document.createElement('tr');for(const v of [x.label,x.change,x.text]){const td=document.createElement('td');td.textContent=v;tr.append(td);}return tr;}));
}
function liveTlEmpty(text){const li=document.createElement('li');li.className='muted';li.textContent=text;return li;}
function renderLiveTactics(sides,teams){
  const cards=sides.map(side=>{
    const card=document.createElement('div'),head=document.createElement('strong');
    head.textContent=teams[side.side]+' · '+side.slot+'번 · '+side.mentality+(side.adjusted?' · 조정 중':'');
    card.className='live-tactic-side '+side.side;card.append(head);
    for(const [label,shape,roles] of [['공 소유',side.inPossession,side.ipRoles],['공 미소유',side.outOfPossession,side.oopRoles]]){
      const line=document.createElement('p'),name=document.createElement('b'),list=document.createElement('span');
      name.textContent=label+'  '+shape;list.textContent=roles.join('  ·  ');line.append(name,list);card.append(line);
    }
    return card;
  });
  $('live-tactic-sides').replaceChildren(...cards);
  $('live-tactic-note').textContent=cards.length?'마지막으로 확인한 전술입니다. 타임라인의 전술 변경은 경기에서 바뀐 것을 읽은 시각에 놓습니다(실제 적용보다 조금 늦을 수 있음). "늦어도 ○분까지 엔진 반영"은 경기 파일에서 성향·팀 지침 반영을 처음 확인한 시각입니다. ?는 역할명 미확인입니다.':'이 경기의 전술 적용 기록이 없습니다. 해설에 나온 변경과 터치라인 지시만 표시합니다.';
}
function renderLiveTimeline(){
  $('live-tactics').hidden=liveTlCat!=='tactic';
  for(const k of Object.keys(liveTlTabs))$('live-tl-'+k).setAttribute('aria-pressed',String(k===liveTlCat));
  const want=liveTlTabs[liveTlCat],rows=[...liveTlItems].reverse().filter(i=>!want||want.includes(i.category)).map(i=>{
    const li=document.createElement('li');li.className=`live-tl-item ${i.side||''} ${i.category}`;
    const when=document.createElement('span');when.className='live-tl-time';when.textContent=i.minute==null?'시작 전':`${i.minute}'${String(i.second??0).padStart(2,'0')}`;
    const tag=document.createElement('span');tag.className='live-tl-tag '+i.category;tag.textContent=liveTlLabels[i.category]||i.category;
    const body=document.createElement('div');const title=document.createElement('strong');title.textContent=i.title;body.append(title);
    if(i.detail){const d=document.createElement('p');d.className='muted';d.textContent=i.detail;body.append(d);}
    li.append(when,tag,body);const sc=liveTlScene(i);
    if(sc){const btn=document.createElement('button');btn.type='button';btn.className='live-tl-scene';btn.textContent='장면';btn.addEventListener('click',()=>openLiveScene(sc.id,true));li.append(btn);}
    return li;});
  $('live-tl-list').replaceChildren(...(rows.length?rows:[liveTlEmpty('해당 항목이 없습니다.')]));
}
for(const k of Object.keys(liveTlTabs))$('live-tl-'+k).addEventListener('click',()=>{liveTlCat=k;renderLiveTimeline();});
// 0.47: highlight scene replay (plugin 1.3.0). Frames are about 0.1 s apart in real time, so playback steps by frame index.
let liveScKey=null,liveScTeams=null,liveScList=[],liveScSig='',liveSc=null,liveScPos=0,liveScPlaying=false,liveScLast=0,liveScSeq=0;
async function loadLiveScenes(m,t){
  const box=$('live-scenes');if(m.key!==liveScKey){liveScKey=m.key;liveScSig='';liveSc=null;liveScStop();$('live-sc-player').hidden=true;}
  liveScTeams=t;
  try{const r=await fetch(`/api/live/${encodeURIComponent(m.key)}/scenes?home=${encodeURIComponent(t.home)}&away=${encodeURIComponent(t.away)}${liveProf(t)}${liveOwn(t)}`),b=await r.json();if(m.key!==liveScKey||!r.ok)return;
    liveScList=b.scenes||[];box.hidden=liveScList.length===0;
    const sig=liveScList.map(x=>[x.scene.id,x.scene.frames,x.items.length,x.brief?.title,x.brief?.text].join(':')).join(',');if(sig===liveScSig)return;liveScSig=sig;renderLiveSceneList();}
  catch(e){}
}
function liveScWhen(m,s){return `${m}'${String(s).padStart(2,'0')}`;}
function liveScTag(box,brief){box.className='live-sc-tag '+(brief?brief.kind+' '+brief.tone:'');box.textContent=brief?.tag||'장면';}
function liveScOutside(){const e=document.createElement('span');e.className='live-sc-outside';e.textContent='하이라이트 밖';return e;}
function renderLiveSceneList(){
  const more=liveScList.filter(x=>x.scene.source).length;$('live-sc-count').textContent=`${liveScList.length}개`+(more?` (하이라이트 밖 ${more}개)`:'');
  $('live-sc-list').replaceChildren(...liveScList.map(x=>{const s=x.scene,b=document.createElement('button');b.type='button';b.className='live-sc-item';b.dataset.id=s.id;
    b.setAttribute('aria-pressed',String(liveSc?.scene.id===s.id));
    const top=x.items.find(i=>i.category==='goal')||x.items.find(i=>i.category==='card')||x.items.find(i=>i.category==='shot')||x.items[0];
    b.title=x.items.map(i=>i.title).join(', ');
    const when=document.createElement('span'),tag=document.createElement('span'),body=document.createElement('span'),title=document.createElement('strong');
    when.className='live-tl-time';when.textContent=liveScWhen(s.startMinute,s.startSecond);liveScTag(tag,x.brief);title.textContent=x.brief?.title||top?.title||'장면';body.append(title);
    if(s.source)title.append(liveScOutside());
    if(x.brief?.text){const text=document.createElement('span');text.className='muted';text.textContent=x.brief.text;body.append(text);}
    b.append(when,tag,body);
    b.addEventListener('click',()=>openLiveScene(s.id,false));return b;}));
}
async function openLiveScene(id,scroll){
  if(!liveScKey)return;const seq=++liveScSeq,t=liveScTeams||{home:'홈',away:'원정'};liveScStop();
  try{const r=await fetch(`/api/live/${encodeURIComponent(liveScKey)}/scenes/${id}?home=${encodeURIComponent(t.home)}&away=${encodeURIComponent(t.away)}${liveProf(t)}`),b=await r.json();if(seq!==liveScSeq)return;
    if(!r.ok)throw new Error(b.error||'장면을 불러오지 못했습니다.');
    liveSc=b;liveSc.names=new Map((b.players||[]).map(p=>[p.uid,p]));liveScPos=0;liveSc.homeDir=liveScHomeDir(b.scene.frames);
    const s=b.scene,top=b.items.find(i=>i.category==='goal')||b.items.find(i=>i.category==='shot')||b.items[0];
    const brief=liveScList.find(x=>x.scene.id===id)?.brief;
    $('live-sc-title').textContent=brief?.title||top?.title||'장면';$('live-sc-tag').hidden=!brief;liveScTag($('live-sc-tag'),brief);
    $('live-sc-text').textContent=brief?.text||'';$('live-sc-text').hidden=!brief?.text;$('live-sc-people').textContent=brief?.people.length?'관여 선수: '+brief.people.join(' · '):'';$('live-sc-people').hidden=!brief?.people.length;
    $('live-sc-outside').hidden=!s.source;$('live-sc-seek').max=String(s.frames.length-1);$('live-sc-player').hidden=false;$('live-scenes').hidden=false;
    $('live-sc-events').replaceChildren(...(b.items.length?b.items.map(i=>{const li=document.createElement('li');li.dataset.order=i.order;
      li.textContent=`${i.minute==null?'':liveScWhen(i.minute,i.second??0)} ${i.title}${i.detail?' — '+i.detail:''}`;return li;}):[liveTlEmpty('이 장면 시간대의 타임라인 항목이 없습니다.')]));
    renderLiveSceneList();renderLiveSceneFrame();if(scroll)$('live-scenes').scrollIntoView({behavior:'smooth',block:'start'});liveScPlay();}
  catch(e){if(seq===liveScSeq){$('live-sc-player').hidden=false;$('live-sc-title').textContent=e.message;for(const k of ['tag','text','people','outside'])$('live-sc-'+k).hidden=true;}}
}
function liveScStop(){liveScPlaying=false;$('live-sc-play').textContent='재생';}
function liveScPlay(){if(!liveSc)return;if(liveScPos>=liveSc.scene.frames.length-1){liveScPos=0;renderLiveSceneFrame();}liveScPlaying=true;liveScLast=performance.now();$('live-sc-play').textContent='일시정지';requestAnimationFrame(liveScTick);}
function liveScTick(now){
  if(!liveScPlaying||!liveSc)return;const n=liveSc.scene.frames.length;
  liveScPos=Math.min(n-1,liveScPos+Math.max(0,now-liveScLast)/(liveSc.scene.frameMs||100)*Number($('live-sc-speed').value));liveScLast=now;renderLiveSceneFrame();
  if(liveScPos>=n-1){liveScStop();return;}requestAnimationFrame(liveScTick);
}
// 18 zones: 1-3 in front of the attacking side's own goal, 16-18 at the opponent's, top (left flank) first when attacking to the right.
// The game gives no attack direction. The player nearest each goal line is normally that side's keeper, so all frames vote:
// 1 = home attacks to the right, -1 = to the left, 0 = unknown (2026-12-26: 1646 of 1647 stored scenes decided).
function liveScHomeDir(frames){
  let v=0;for(const f of frames){if(f.p.length<8)continue;let a=f.p[0],b=f.p[0];for(const q of f.p){if(q[3]<a[3])a=q;if(q[3]>b[3])b=q;}v+=(a[1]===0?1:-1)+(b[1]===1?1:-1);}
  return Math.sign(v);
}
function liveScZone(x,y,dir){ // pitch metres (0-105, 0-68)
  if(x<0||x>105||y<0||y>68)return null;const c=Math.min(5,Math.floor(x/17.5)),r=Math.min(2,Math.floor(y/(68/3)));
  return dir>0?c*3+r+1:(5-c)*3+(2-r)+1;
}
function liveScZoneDir(){
  const mode=$('live-sc-zones').value;if(mode==='off'||!liveSc||/^Penalt/.test(liveSc.scene.period||''))return 0;
  return liveSc.homeDir*((mode==='own')===((liveScTeams?.own||'home')==='home')?1:-1);
}
// Who gets to a place first (0.7 s on the present course, then 7 m/s in a straight line). Checked on 5473 passes of five matches:
// names the side that gets the ball 91 % of the time (nearest player 87 %), research/space-20261227.
const spaceNx=60,spaceNy=40;
function liveScTimes(frames){ // frames of a highlight come several to one quarter second
  const t=[];for(let i=0;i<frames.length;){let j=i;while(j<frames.length&&frames[j].ts===frames[i].ts)j++;for(let q=i;q<j;q++)t.push((frames[i].ts+(q-i)/(j-i))/4);i=j;}return t;
}
function liveScVelocity(frames,times,i,uid){ // metres a second as [x, y]; 0 where the player jumps, is missing or the scene is cut
  let a=i,b=i;while(a>0&&times[i]-times[a]<.5&&times[a]-times[a-1]<=1)a--;while(b<frames.length-1&&times[b]-times[i]<.5&&times[b+1]-times[b]<=1)b++;
  const p=frames[a].p.find(q=>q[0]===uid),r=frames[b].p.find(q=>q[0]===uid),dt=times[b]-times[a];if(!p||!r||dt<=0)return [0,0];
  const v=[(r[3]-p[3])/dt,(r[2]-p[2])/dt];return Math.hypot(v[0],v[1])>12?[0,0]:v;
}
function liveScSpace(men){ // men: [side, x, y, vx, vy] in pitch metres; home's chance per cell, or null with too few players
  if([0,1].some(t=>men.filter(q=>q[0]===t).length<7))return null;
  const at=men.map(q=>[q[0],q[1]+.7*q[3],q[2]+.7*q[4]]),out=new Float64Array(spaceNx*spaceNy);
  for(let r=0;r<spaceNy;r++)for(let c=0;c<spaceNx;c++){const x=(c+.5)*105/spaceNx,y=(r+.5)*68/spaceNy,best=[1e9,1e9];
    for(const q of at){const d=Math.hypot(q[1]-x,q[2]-y);if(d<best[q[0]])best[q[0]]=d;}
    out[r*spaceNx+c]=1/(1+Math.exp(-(best[1]-best[0])/7/.25));}
  return out;
}
function liveScSpaceShare(map,inside){let n=0,v=0;for(let r=0;r<spaceNy;r++)for(let c=0;c<spaceNx;c++)if(inside((c+.5)*105/spaceNx,(r+.5)*68/spaceNy)){n++;v+=map[r*spaceNx+c];}return n?v/n*100:null;}
function liveScSpaceDraw(p,map){
  const w=105/spaceNx,h=68/spaceNy,band=v=>v>=.85?0:v>=.65?1:v>.35?-1:v>.15?2:3,d=['','','',''];
  for(let r=0;r<spaceNy;r++)for(let c=0;c<spaceNx;){const k=band(map[r*spaceNx+c]);let e=c+1;while(e<spaceNx&&band(map[r*spaceNx+e])===k)e++;
    if(k>=0)d[k]+=`M${(c*w).toFixed(2)} ${(r*h).toFixed(2)}h${((e-c)*w).toFixed(2)}v${h.toFixed(2)}h${(-(e-c)*w).toFixed(2)}z`;c=e;}
  d.forEach((x,k)=>{if(x)p.append(liveSvg('path',{d:x,class:'live-space',fill:k<2?'#2f7fe0':'#e8772e','fill-opacity':k===0||k===3?.55:.28,'shape-rendering':'crispEdges'}));});
}
function liveScSpaceText(map,bx,by){
  const own=liveScTeams?.own||null,us=own||'home',other=us==='home'?'away':'home',dir=liveSc.homeDir*(us==='home'?1:-1),name=own?['우리','상대']:['홈','원정'],box=$('live-sc-space-text');
  if(!map){box.replaceChildren(document.createTextNode('선수가 모두 기록되지 않은 순간이라 공간을 계산하지 않습니다.'));return;}
  const pct=f=>{const v=liveScSpaceShare(map,f);return v==null?null:Math.round(us==='home'?v:100-v);},part=(label,v,side)=>{const e=document.createElement('span');e.className=(side===0?us:other)==='home'?'us':'them';e.textContent=`${name[side]} ${side===0?v:100-v}%`;return [document.createTextNode(label+' '),e];};
  const ours=dir>0?x=>x<35:x=>x>70,theirs=dir>0?x=>x>70:x=>x<35,all=pct(()=>true),out=[...part('경기장 전체',all,0),document.createTextNode(' / '),part('',all,1)[1]];
  if(dir)out.push(document.createTextNode(' · '),...part(`${name[1]} 골문 쪽 1/3`,pct(theirs),0),document.createTextNode(' · '),...part(`${name[0]} 골문 쪽 1/3`,pct(ours),1));
  const near=bx==null?null:pct((x,y)=>Math.hypot(x-bx,y-by)<=10);if(near!=null)out.push(document.createTextNode(' · '),...part('공 주변 10m',near,0));
  box.replaceChildren(...out);
}
function livePitchLines(p){
  p.append(liveSvg('rect',{x:0,y:0,width:105,height:68,fill:'#123524',stroke:'#cfe8d6','stroke-width':.4}),liveSvg('line',{x1:52.5,x2:52.5,y1:0,y2:68,stroke:'#cfe8d6','stroke-width':.4}),liveSvg('circle',{cx:52.5,cy:34,r:9.15,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),
    liveSvg('rect',{x:0,y:13.84,width:16.5,height:40.32,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),liveSvg('rect',{x:88.5,y:13.84,width:16.5,height:40.32,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),
    liveSvg('rect',{x:0,y:24.84,width:5.5,height:18.32,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),liveSvg('rect',{x:99.5,y:24.84,width:5.5,height:18.32,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),
    liveSvg('rect',{x:-1.5,y:30.34,width:1.5,height:7.32,fill:'none',stroke:'#ffffff','stroke-width':.4}),liveSvg('rect',{x:105,y:30.34,width:1.5,height:7.32,fill:'none',stroke:'#ffffff','stroke-width':.4}));
}
function renderLiveSceneFrame(){
  if(!liveSc)return;const fr=liveSc.scene.frames,i=Math.floor(liveScPos),k=liveScPos-i,a=fr[i],b=fr[Math.min(i+1,fr.length-1)],p=$('live-sc-pitch');
  const L=(x,y)=>x+(y-x)*k;p.replaceChildren();
  livePitchLines(p);
  // In a match file of another program the ball is mostly not recorded: e = estimate between two players who touched it, else none (0.58).
  const pt=f=>f.b?[f.b[2],f.b[0],f.b[1]]:f.e?[f.e[1],f.e[0],0]:null,pa=pt(a),pb=pt(b)&&!a.b===!b.b?pt(b):pa,guess=!a.b;
  const bx=pa?L(pa[0],pb[0])+52.5:null,by=pa?L(pa[1],pb[1])+34:null,dir=liveScZoneDir(),ballZone=dir&&pa?liveScZone(bx,by,dir):null,off=$('live-sc-zones').value==='off';
  const space=$('live-sc-space').checked;$('live-sc-space-info').hidden=!space;
  if(space){
    const times=liveSc.times||(liveSc.times=liveScTimes(fr)),map=liveScSpace(a.p.map(q=>{const r=b.p.find(n=>n[0]===q[0])||q,v=liveScVelocity(fr,times,i,q[0]);return [q[1],L(q[3],r[3])+52.5,L(q[2],r[2])+34,v[0],v[1]];}));
    if(map)liveScSpaceDraw(p,map);liveScSpaceText(map,bx,by);
  }
  if(dir)for(let c=0;c<6;c++)for(let r=0;r<3;r++){
    const x=c*17.5,y=r*68/3,z=liveScZone(x+1,y+1,dir),on=z===ballZone,g=liveSvg('g',{class:'live-zone'+(on?' on':''),'data-zone':z});
    g.append(liveSvg('rect',{x,y,width:17.5,height:68/3,fill:z>12?'#c98a2b':z>6?'#b8b83a':'#3fae5a','fill-opacity':space?0:on?.42:.13,stroke:space&&on?'#ffffff':'#cfe8d6','stroke-opacity':space&&on?1:space?.3:.55,'stroke-width':space&&on?.5:.2}),
      liveSvg('text',{x:x+1.2,y:y+4,fill:'#ffffff','fill-opacity':on?1:.6,'font-size':3.4,'font-weight':700},String(z)));p.append(g);}
  const attacker=$('live-sc-zones').value==='own'?(liveScTeams?.own?'우리':'홈'):(liveScTeams?.own?'상대':'원정');
  $('live-sc-zone').textContent=off?'':dir?`${attacker} 공격 방향 ${dir>0?'→':'←'} · ${pa?`공${guess?'(추정)':a.g?'(이어 채움)':''} ${ballZone?ballZone+'구역':'경기장 밖'}`:'공 위치 없음'}`:'공격 방향을 확인하지 못해 구역을 표시하지 않습니다.';
  const next=new Map(b.p.map(q=>[q[0],q]));
  for(const q of a.p){const r=next.get(q[0])||q,cx=L(q[3],r[3])+52.5,cy=L(q[2],r[2])+34,info=liveSc.names.get(q[0]);
    const g=liveSvg('g',{});g.append(liveSvg('circle',{cx,cy,r:1.6,fill:q[1]===0?'#5aa9ff':'#ff9f5a',stroke:'#0b131b','stroke-width':.3}),
      liveSvg('text',{x:cx,y:cy+.8,fill:'#0b131b','font-size':2,'text-anchor':'middle','font-weight':700},info?.number!=null?String(info.number):''));
    const t=document.createElementNS('http://www.w3.org/2000/svg','title');t.textContent=info?.name||'선수';g.append(t);p.append(g);}
  const trail=fr.slice(Math.max(0,i-(liveSc.scene.frameMs?4:10)),i+1).filter(f=>f.b).map(f=>`${(f.b[2]+52.5).toFixed(2)},${(f.b[0]+34).toFixed(2)}`).join(' ');
  if(i>0&&trail)p.append(liveSvg('polyline',{points:trail,fill:'none',stroke:'#ffffff','stroke-opacity':.45,'stroke-width':.35}));
  if(pa)p.append(liveSvg('circle',guess?{cx:bx,cy:by,r:1.3,fill:'none',stroke:'#ffffff','stroke-width':.35,'stroke-dasharray':'.8 .5'}
    :{cx:bx,cy:by,r:.8+Math.min(1.2,Math.max(0,L(pa[2],pb[2]))*.15),fill:'#ffffff','fill-opacity':L(liveBallShade(a),liveBallShade(b.b?b:a))}));
  $('live-sc-seek').value=String(i);$('live-sc-time').textContent=`${liveScWhen(a.m,a.s)} · ${i+1}/${fr.length}`;
  for(const li of $('live-sc-events').children)if(li.dataset.order)li.classList.toggle('reached',a.ts>=Number(li.dataset.order));
}
$('live-sc-play').addEventListener('click',()=>{if(liveScPlaying)liveScStop();else liveScPlay();});
$('live-sc-zones').addEventListener('change',renderLiveSceneFrame);
try{$('live-sc-space').checked=localStorage.getItem('fm27.scene.space')==='1';}catch{}
$('live-sc-space').addEventListener('change',()=>{try{localStorage.setItem('fm27.scene.space',$('live-sc-space').checked?'1':'0');}catch{}renderLiveSceneFrame();});
$('live-sc-restart').addEventListener('click',()=>{liveScPos=0;renderLiveSceneFrame();});
$('live-sc-seek').addEventListener('input',e=>{liveScStop();liveScPos=Number(e.target.value);renderLiveSceneFrame();});
// 0.61: match analysis tab. Where the teams stood, from the recorded positions (calculated by the analyzer, nothing stored).
let anSeq=0,anChoice='',anSeason='',anReport=null,anTeams=null,anLoaded='',anWho=null;
const anPeriods={0:'전체',1:'전반',2:'후반',3:'연장 전반',4:'연장 후반'},anColors=['#5aa9ff','#ff9f5a'],anLeast=240;
const anSide=team=>['home','away'][team]===(anTeams?.own||'home');            // our team (home when unknown)
const anName=team=>team===0?anTeams.home:anTeams.away;
function anClear(text){anReport=null;$('an-body').hidden=true;$('an-status').textContent=text;}
async function loadAnalysis(){
  const seq=++anSeq,profile=selectedProfileId,own=profile?'?profile='+encodeURIComponent(profile):'';
  try{
    const [lr,kr]=await Promise.all([fetch('/api/live'+own),fetch('/api/analysis'+own)]),live=await lr.json(),list=await kr.json();if(seq!==anSeq)return;
    if(!lr.ok||!kr.ok)throw new Error(live.error||list.error||'경기 목록을 불러오지 못했습니다.');
    const keys=new Set(list.keys),playing=live.current?.key,all=live.matches.filter(m=>keys.has(m.key)&&m.key!==playing),ss=$('an-season'),sel=$('an-select');
    const seasons=[...new Set(all.map(m=>m.season))].sort().reverse();ss.replaceChildren();sel.replaceChildren();
    for(const s of seasons){const o=document.createElement('option');o.value=s;o.textContent=`${s} (${all.filter(m=>m.season===s).length}경기)`;ss.append(o);}
    if(!all.length){anLoaded='';anClear('선수 위치가 저장된 경기가 없습니다. 분석기를 켠 채 경기를 진행하면 경기가 끝난 뒤 여기에서 볼 수 있습니다.');return;}
    const season=seasons.includes(anSeason)?anSeason:seasons[0],shown=all.filter(m=>m.season===season);ss.value=season;
    for(const m of shown){const t=liveTeams(m),o=document.createElement('option');o.value=m.key;o.textContent=`${m.date} ${t.home} ${m.homeGoals}-${m.awayGoals} ${t.away}`;sel.append(o);}
    const want=shown.some(m=>m.key===anChoice)?anChoice:shown[0].key,m=shown.find(x=>x.key===want);sel.value=want;
    const sig=[profile,want,m.lastSeenAtUtc].join('|');anTeams=liveTeams(m);
    if(sig!==anLoaded||!anReport){
      anLoaded='';anClear('대형을 계산하는 중입니다…');
      const [r,g]=await Promise.all([fetch('/api/live/'+encodeURIComponent(want)+'/shape'+own),fetch('/api/live/'+encodeURIComponent(want)+own)]),body=await r.json(),game=await g.json();if(seq!==anSeq)return;
      if(!r.ok)throw new Error(body.error||'대형을 계산하지 못했습니다.');
      anReport={...body,game:g.ok?game.samples?.[game.samples.length-1]:null};anLoaded=sig;anWho=null;
      const ps=$('an-period'),keep=ps.value;ps.replaceChildren();for(const p of body.possession){const o=document.createElement('option');o.value=String(p.period);o.textContent=anPeriods[p.period]||'구간 '+p.period;ps.append(o);}
      ps.value=body.possession.some(p=>String(p.period)===keep)?keep:String(body.possession[0].period);
    }
    $('an-body').hidden=false;renderAnalysis();
  }catch(e){if(seq===anSeq){anLoaded='';anClear(e.message);}}
}
// Parts of a player added up for the chosen period and ball state. phase: all, us (our team has the ball), them.
function anSum(p,period,phase){
  const with_=phase==='all'?null:(phase==='us')===anSide(p.team),out={n:0,x:0,z:0,ticks:0,km:0,map:new Array(anReport.mapColumns*anReport.mapRows).fill(0)};
  for(const q of p.parts){if(period&&q.period!==period)continue;out.ticks+=q.ticks;out.km+=q.km;
    for(const [cell,map,own] of [[q.own,q.ownMap,true],[q.other,q.otherMap,false],[q.loose,q.looseMap,null]]){if(with_!==null&&own!==with_)continue;
      out.n+=cell.n;out.x+=cell.x*cell.n;out.z+=cell.z*cell.n;map.forEach((v,i)=>out.map[i]+=v);}}
  if(out.n){out.x/=out.n;out.z/=out.n;}return out;
}
const anPlayerName=p=>latestRoster?.roster?.players?.find(x=>String(x.personUid)===String(p.uid))?.name||p.name;
const anClock=ticks=>Math.round(ticks/240)+'분';
// Names beside the dots: each takes a free place that does not look like another player's.
function anNames(svg,dots){
  const taken=dots.map(d=>[d.x-2.1,d.y-2.1,d.x+2.1,d.y+2.1]);
  let placed=0;for(const d of dots){const text=anPlayerName(d.p).split(' ').pop(),w=[...text].reduce((a,c)=>a+(c.charCodeAt(0)>0x2e80?1:.6),0)*2+.8,h=2.6;let best=null;
    for(const gap of [0,1.8,4,6.5])for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0],[1,1],[-1,1],[1,-1],[-1,-1]]){const cx=d.x+dx*(2.3+gap+w/2)*(dy&&dx?.7:1),cy=d.y+dy*(2.2+gap+h/2),b=[cx-w/2,cy-h/2,cx+w/2,cy+h/2];let cost=gap/10;
      // The name must not look like another player's.
      const away=o=>Math.hypot(Math.max(b[0]-o.x,0,o.x-b[2]),Math.max(b[1]-o.y,0,o.y-b[3])),mine=away(d);for(const o of dots)if(o!==d&&away(o)<mine+.6)cost+=3;
      for(const o of taken)cost+=Math.max(0,Math.min(b[2],o[2])-Math.max(b[0],o[0]))*Math.max(0,Math.min(b[3],o[3])-Math.max(b[1],o[1]));
      if(b[0]<0||b[2]>105||b[1]<0||b[3]>68)cost+=50;if(!best||cost<best.cost)best={cost,cx,cy,b,gap};}
    taken.push(best.b);if(best.gap)svg.insertBefore?.(liveSvg('line',{x1:d.x,y1:d.y,x2:best.cx,y2:best.cy,stroke:anColors[d.p.team],'stroke-width':.25,'stroke-opacity':.8,'pointer-events':'none'}),svg.children[svg.children.length-placed-dots.length]);
    placed++;svg.append(liveSvg('text',{x:best.cx.toFixed(2),y:(best.cy+.7).toFixed(2),fill:['#cfe6ff','#ffdcbd'][d.p.team],'font-size':2,'text-anchor':'middle','font-weight':600,stroke:'#0b131b','stroke-width':.45,'paint-order':'stroke','pointer-events':'none'},text));}
}
function renderAnalysis(){
  if(!anReport)return;const r=anReport,period=Number($('an-period').value)||0,phase=$('an-phase').value,teams=$('an-team').value,subs=$('an-subs').checked;
  const poss=r.possession.find(p=>p.period===period)||r.possession[0],us=anSide(0)?0:1,them=1-us,decided=poss.home+poss.away;
  const share=team=>decided?Math.round(100*(team===0?poss.home:poss.away)/decided)+'%':'—';
  $('an-status').textContent=`${anTeams.home} 대 ${anTeams.away} · 기록된 순간 ${(100*r.recorded).toFixed(1)}%`+(anTeams.note?' · '+anTeams.note:'');
  const warn=[];if(!r.distance)warn.push('경기의 일부 순간이 빠진 기록이라 뛴 거리는 표시하지 않습니다.');
  if(r.ballRead<.6)warn.push(`공 위치를 직접 읽은 순간이 ${Math.round(100*r.ballRead)}%뿐이라 공 소유 구분은 부정확할 수 있습니다.`);
  $('an-warning').hidden=!warn.length;$('an-warning').textContent=warn.join(' ');
  // Picture: both teams as in the match, our team attacking to the right.
  const dots=[];for(const p of r.players){if(teams==='us'&&p.team!==us||teams==='them'&&p.team!==them||!subs&&!p.started)continue;const s=anSum(p,period,phase);if(s.n<anLeast)continue;
    const d=p.team===us?1:-1;dots.push({p,s,x:s.x*d+52.5,y:s.z*d+34});}
  const svg=$('an-pitch');svg.replaceChildren();livePitchLines(svg);
  for(const d of dots){const g=liveSvg('g',{class:'an-dot'+(d.p.uid===anWho?' on':''),tabindex:0,role:'button','aria-label':anPlayerName(d.p)+' 히트맵 보기'});
    g.append(liveSvg('title',{},`${anPlayerName(d.p)} · ${anName(d.p.team)} · ${anClock(d.s.ticks)} 출전`),liveSvg('circle',{cx:d.x,cy:d.y,r:2.1,fill:anColors[d.p.team],stroke:d.p.uid===anWho?'#ffffff':'#0b131b','stroke-width':d.p.uid===anWho?.6:.4,...(d.p.started?{}:{'stroke-dasharray':'.9 .6',stroke:'#ffffff'})}),
      liveSvg('text',{x:d.x,y:d.y+.8,fill:'#0b131b','font-size':2.2,'text-anchor':'middle','font-weight':700},d.p.number==null?'':String(d.p.number)));
    const pick=()=>anPick(d.p.uid);g.addEventListener('click',pick);g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick();}});svg.append(g);}
  anNames(svg,dots);
  const legend=$('an-legend');legend.replaceChildren();for(const team of [us,them]){if(teams==='us'&&team!==us||teams==='them'&&team!==them)continue;const e=document.createElement('span'),i=document.createElement('i');i.style.background=anColors[team];e.append(i,document.createTextNode(`${anName(team)} ${team===us?'→':'←'} 공격`));legend.append(e);}
  $('an-pitch-note').textContent=dots.length?`공이 움직이는 동안의 평균 위치입니다. 1분 미만 선수는 뺐습니다.${subs?' 점선 테두리는 교체로 들어온 선수입니다.':''}`:'이 조건에 맞는 자료가 없습니다.';
  // Shape table
  $('an-own-name').textContent=anName(us);$('an-other-name').textContent=anName(them);
  const cell=(team,ph)=>r.teams.find(x=>x.period===poss.period&&x.team===team&&x.phase===ph),rows=[];
  const row=(label,values,title)=>{const tr=document.createElement('tr'),th=document.createElement('th');th.textContent=label;th.scope='row';if(title)th.title=title;tr.append(th);for(const [v,t] of values){const td=document.createElement('td');td.textContent=v;if(t)td.title=t;tr.append(td);}rows.push(tr);};
  for(const [key,label,title] of [['width','팀 폭','가장 왼쪽 선수와 가장 오른쪽 선수 사이'],['depth','팀 깊이','가장 앞 선수와 가장 뒤 선수 사이'],['line','수비 라인 높이 (추정)','자기 골라인에서 뒤쪽 두 번째·세 번째 선수까지']])
    row(label,[[us,'own'],[us,'other'],[them,'own'],[them,'other']].map(([t,ph])=>{const c=cell(t,ph);return c&&c.n>=anLeast?[c[key].mid.toFixed(1)+'m',`절반의 시간은 ${c[key].low.toFixed(1)}~${c[key].high.toFixed(1)}m`]:['—'];}),title);
  $('an-shape-rows').replaceChildren(...rows);
  const km=team=>r.players.filter(p=>p.team===team).reduce((a,p)=>a+anSum(p,period,'all').km,0),game=team=>r.game?.[['home','away'][team]]?.DistanceRan;
  $('an-facts').textContent=`공을 가진 시간 ${anName(us)} ${share(us)} · ${anName(them)} ${share(them)} (게임의 점유율은 패스 비율이라 다를 수 있습니다)`+
    (r.distance?` · 공이 움직인 시간 ${Math.round(poss.inPlay/240)}분 · 뛴 거리 ${km(us).toFixed(1)}km 대 ${km(them).toFixed(1)}km`+(period===0&&game(us)&&game(them)?` (게임 통계 ${game(us)}km 대 ${game(them)}km)`:''):'');
  // Players
  const list=[];for(const team of [us,them]){if(teams==='us'&&team!==us||teams==='them'&&team!==them)continue;const head=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.className='live-squad-group';td.textContent=anName(team);head.append(td);list.push(head);
    for(const [p,s] of r.players.filter(p=>p.team===team).map(p=>[p,anSum(p,period,phase),anSum(p,period,'all')]).filter(x=>x[1].ticks>0).sort((a,b)=>b[0].keeper-a[0].keeper||b[0].started-a[0].started||a[1].x-b[1].x)){
      const tr=document.createElement('tr');tr.className=p.uid===anWho?'selected':'';const first=document.createElement('td'),b=document.createElement('button');b.type='button';b.className='an-name';b.textContent=anPlayerName(p)+(p.keeper?' (GK)':p.started?'':' (교체)');b.addEventListener('click',()=>anPick(p.uid));first.append(b);tr.append(first);
      const side=s.z<-11.3?'왼쪽':s.z>11.3?'오른쪽':'가운데';
      for(const v of [p.number??'—',anClock(s.ticks),r.distance?s.km.toFixed(1)+'km':'—',s.n>=anLeast?`${(s.x+52.5).toFixed(0)}m · ${side}`:'—']){const c=document.createElement('td');c.textContent=String(v);tr.append(c);}list.push(tr);}}
  $('an-player-rows').replaceChildren(...list);
  renderAnalysisMap(period,phase,us);renderAnalysisPasses(period,us);
}
function anPick(uid){anWho=uid;renderAnalysis();const e=$('an-map-box');if(e.scrollIntoView)e.scrollIntoView({block:'nearest',behavior:'smooth'});}
function renderAnalysisMap(period,phase,us){
  const r=anReport,shown=r.players.filter(p=>anSum(p,period,phase).n>0),sel=$('an-player');
  if(!shown.length){sel.replaceChildren();$('an-map').replaceChildren();$('an-map-note').textContent='이 조건에 맞는 자료가 없습니다.';return;}
  const p=shown.find(x=>x.uid===anWho)||[...shown].filter(x=>x.team===us&&!x.keeper).sort((a,b)=>anSum(b,period,phase).n-anSum(a,period,phase).n)[0]||shown[0];
  sel.replaceChildren();for(const team of [us,1-us])for(const q of shown.filter(x=>x.team===team)){const o=document.createElement('option');o.value=String(q.uid);o.textContent=`${anName(team)} · ${anPlayerName(q)}`;sel.append(o);}sel.value=String(p.uid);
  const s=anSum(p,period,phase),svg=$('an-map'),w=105/r.mapColumns,h=68/r.mapRows,max=Math.max(...s.map);svg.replaceChildren();livePitchLines(svg);
  s.map.forEach((v,i)=>{if(!v)return;const e=liveSvg('rect',{x:(i%r.mapColumns)*w,y:Math.floor(i/r.mapColumns)*h,width:w,height:h,fill:'#ffd166','fill-opacity':(.08+.84*Math.sqrt(v/max)).toFixed(3),class:'an-cell'});e.append(liveSvg('title',{},`${(100*v/s.n).toFixed(1)}% · ${Math.round(v/4)}초`));svg.append(e);});
  svg.append(liveSvg('circle',{cx:s.x+52.5,cy:s.z+34,r:1.5,fill:anColors[p.team],stroke:'#ffffff','stroke-width':.5}));
  $('an-map-note').textContent=`${anPlayerName(p)} · 오른쪽으로 공격 · 밝을수록 오래 머문 곳 · 점은 평균 위치 · ${(s.n/240).toFixed(1)}분 기준`+(s.n<anLeast?' (자료가 1분 미만이라 참고만 하세요)':'');
}
// 0.62: passes found in the positions and the game's pressing figure by time.
let anView='shape';
function anShow(view){anView=view;for(const v of ['shape','passes']){$('an-view-'+v).className=v===view?'secondary selected':'secondary';$('an-view-'+v).setAttribute('aria-pressed',String(v===view));$('an-'+v).hidden=v!==view;}renderAnalysis();}
const anRatio=(a,b)=>b?Math.round(100*a/b)+'%':'—';
function anPressRows(us){
  // Quarters of an hour by the match clock; stoppage time belongs to the last one of its half.
  const r=anReport,start={1:0,2:45,3:90,4:105},size={1:3,2:3,3:1,4:1},rows=[],both=[us,1-us].map(team=>r.press.find(p=>p.team===team));
  const at=(p,ts)=>{let v={passes:0,actions:0};for(const q of p.points){if(q.ts>ts)break;v=q;}return v;};
  const part=(from,to)=>both.map(p=>{if(!p||!p.points.length)return null;const a=at(p,from),b=at(p,to);return {passes:b.passes-a.passes,actions:b.actions-a.actions};});
  const game=both.map(p=>p?{game:p.game,...(p.points.length?p.points[p.points.length-1]:{})}:null);rows.push(['경기 전체',game,true]);
  if(!both.some(p=>p?.points.length))return rows;
  for(const q of r.periods){if(!start.hasOwnProperty(q.period))continue;rows.push([anPeriods[q.period],part(q.period===1?-1:q.from-1,q.to),true]);
    for(let k=0;k<size[q.period];k++){if(size[q.period]===1)break;const a=k?q.from+k*3600:q.from-1,b=k===size[q.period]-1?q.to:q.from+(k+1)*3600;if(a>=q.to)break;rows.push([`${start[q.period]+15*k}–${start[q.period]+15*(k+1)}분`,part(a,Math.min(b,q.to)),false]);}}
  return rows;
}
function renderAnalysisPasses(period,us){
  const r=anReport,own=$('an-pass-team').value!=='them',team=own?us:1-us,least=Number($('an-pass-min').value)||1,subs=$('an-pass-subs').checked,has=!!r.passes;
  $('an-pass-missing').hidden=has;$('an-pass-body').hidden=!has;
  $('an-press-own').textContent=anName(us);$('an-press-other').textContent=anName(1-us);
  const press=anPressRows(us),value=v=>!v?null:v.game!=null?v.game:v.actions?v.passes/v.actions:null,most=Math.max(1,...press.flatMap(x=>x[1].map(v=>value(v)||0)));
  $('an-press-rows').replaceChildren(...press.map(([label,cells,main])=>{const tr=document.createElement('tr'),th=document.createElement('th');th.scope='row';th.textContent=label;if(main)tr.className='main';tr.append(th);
    cells.forEach((v,i)=>{const td=document.createElement('td'),x=value(v),bar=document.createElement('span'),t=document.createElement('span');bar.className='an-bar';bar.style.background=anColors[i?1-us:us];bar.style.width=x==null?'0':Math.round(90*x/most)+'px';
      t.textContent=!v?'—':(x==null?'수비 행동 없음':x.toFixed(1))+(v.actions!=null?` (${v.passes} ÷ ${v.actions})`:'');td.append(bar,t);tr.append(td);});return tr;}));
  if(!has)return;
  const list=r.passes.filter(p=>!period||p.period===period),of=new Map(r.players.map(p=>[p.uid,p])),mine=list.filter(p=>of.get(p.from)?.team===team);
  const stat=new Map(),get=uid=>{if(!stat.has(uid))stat.set(uid,{tried:0,done:0,got:0,past:0,to:new Map()});return stat.get(uid);},pairs=new Map();
  for(const p of mine){const s=get(p.from);s.tried++;if(!p.done)continue;s.done++;s.past+=p.past;s.to.set(p.to,(s.to.get(p.to)||0)+1);get(p.to).got++;
    const key=p.from<p.to?p.from+'|'+p.to:p.to+'|'+p.from,e=pairs.get(key)||{a:Math.min(p.from,p.to),b:Math.max(p.from,p.to),ab:0,ba:0};p.from===e.a?e.ab++:e.ba++;pairs.set(key,e);}
  // Network: where each player stood on average while his team had the ball.
  const svg=$('an-net');svg.replaceChildren();livePitchLines(svg);const dots=[];
  for(const [uid,s] of stat){const p=of.get(uid);if(!p||!subs&&!p.started)continue;let n=0,x=0,z=0;for(const q of p.parts)if(!period||q.period===period){n+=q.own.n;x+=q.own.x*q.own.n;z+=q.own.z*q.own.n;}
    if(n<anLeast/2)continue;dots.push({p,s,uid,x:x/n+52.5,y:z/n+34,r:1.7+Math.min(2,Math.sqrt(s.done+s.got)*.17)});}
  const place=new Map(dots.map(d=>[d.uid,d])),links=[...pairs.values()].filter(e=>e.ab+e.ba>=least&&place.has(e.a)&&place.has(e.b)).sort((a,b)=>a.ab+a.ba-b.ab-b.ba),top=Math.max(1,...links.map(e=>e.ab+e.ba)),focus=place.has(anWho);
  for(const e of links){const a=place.get(e.a),b=place.get(e.b),n=e.ab+e.ba,on=!focus||e.a===anWho||e.b===anWho,g=liveSvg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#ffd166','stroke-width':(.3+1.7*n/top).toFixed(2),'stroke-opacity':on?(.35+.6*n/top).toFixed(2):.08,'stroke-linecap':'round',class:'an-link'});
    g.append(liveSvg('title',{},`${anPlayerName(a.p)} → ${anPlayerName(b.p)} ${e.ab}회 · 반대로 ${e.ba}회`));svg.append(g);}
  for(const d of dots){const g=liveSvg('g',{class:'an-dot',tabindex:0,role:'button','aria-label':anPlayerName(d.p)+'의 연결만 보기'});
    g.append(liveSvg('title',{},`${anPlayerName(d.p)} · 성공 ${d.s.done}/${d.s.tried} · 받음 ${d.s.got}`),liveSvg('circle',{cx:d.x,cy:d.y,r:d.r.toFixed(2),fill:anColors[team],stroke:d.uid===anWho?'#ffffff':'#0b131b','stroke-width':d.uid===anWho?.6:.4,...(d.p.started?{}:{'stroke-dasharray':'.9 .6',stroke:'#ffffff'})}),
      liveSvg('text',{x:d.x,y:d.y+.8,fill:'#0b131b','font-size':2.2,'text-anchor':'middle','font-weight':700},d.p.number==null?'':String(d.p.number)));
    const pick=()=>{anWho=anWho===d.uid?null:d.uid;renderAnalysis();};g.addEventListener('click',pick);g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick();}});svg.append(g);}
  anNames(svg,dots);
  $('an-net-note').textContent=`${anName(team)} · 오른쪽으로 공격 · 자리는 공을 가졌을 때의 평균 위치 · 선은 두 선수가 주고받은 성공 패스 ${least}회 이상(굵을수록 많음)`+(focus?` · ${anPlayerName(of.get(anWho))}의 연결만 표시(다시 누르면 전체)`:' · 선수를 누르면 그 선수의 연결만 보입니다');
  const total=t=>{const l=list.filter(p=>of.get(p.from)?.team===t);return [l.filter(p=>p.done).length,l.length];},line=t=>{const [d,n]=total(t),g=r.game?.[['home','away'][t]];return `${anName(t)} ${d}/${n} (${anRatio(d,n)})`+(period===0&&g?.PassAttempts?` — 게임 통계 ${g.PassCompleted}/${g.PassAttempts}`:'');};
  $('an-pass-facts').textContent=`패스 성공/시도: ${line(us)} · ${line(1-us)}`;
  $('an-pass-rows').replaceChildren(...[...stat].filter(([uid])=>of.has(uid)).sort((a,b)=>b[1].done-a[1].done).map(([uid,s])=>{const p=of.get(uid),tr=document.createElement('tr'),first=document.createElement('td'),b=document.createElement('button');tr.className=uid===anWho?'selected':'';
    b.type='button';b.className='an-name';b.textContent=anPlayerName(p)+(p.started?'':' (교체)');b.addEventListener('click',()=>{anWho=anWho===uid?null:uid;renderAnalysis();});first.append(b);tr.append(first);
    const best=[...s.to].sort((x,y)=>y[1]-x[1])[0];for(const v of [`${s.done}/${s.tried}`,anRatio(s.done,s.tried),s.got,s.past,best?`${anPlayerName(of.get(best[0])||{name:'—'})} ${best[1]}회`:'—']){const c=document.createElement('td');c.textContent=String(v);tr.append(c);}return tr;}));
}
// Puts a question about this match into the AI tab; the user reads it and starts it.
$('an-ai').addEventListener('click',()=>{
  if(!anReport||!anTeams)return;$('tab-ai').click();
  if(aiController)return;reportSelect('auto');const date=anReport.key.slice(0,10);
  $('ai-question').value=`${date} ${anTeams.home} 대 ${anTeams.away} 경기를 경기 분석 자료(fm_shape: 대형, 패스 연결, 압박)와 경기 기록으로 분석해 줘. 전후반에 무엇이 달라졌는지, 지시한 전술대로 섰는지, 다음 경기에서 고칠 점을 알려 줘.`;
  if($('ai-question').focus)$('ai-question').focus();
});
for(const v of ['shape','passes'])$('an-view-'+v).addEventListener('click',()=>anShow(v));
for(const id of ['an-pass-team','an-pass-min','an-pass-subs'])$(id).addEventListener('change',()=>renderAnalysis());
for(const id of ['an-period','an-phase','an-team','an-subs'])$(id).addEventListener('change',renderAnalysis);
$('an-player').addEventListener('change',()=>{anWho=anReport.players.find(p=>String(p.uid)===$('an-player').value)?.uid??null;renderAnalysis();});
$('an-select').addEventListener('change',()=>{anChoice=$('an-select').value;loadAnalysis();});
$('an-season').addEventListener('change',()=>{anSeason=$('an-season').value;anChoice='';loadAnalysis();});
// 0.64: the same figures for every recorded match. Rows come from the analyzer; choosing, grouping and averages happen here.
let trOn=false,trRows=null,trOf='',trSeq=0;
const trShape=(side,ball,key)=>m=>m[side][ball][key];
// ball: needs the ball in both halves. us/them: value of each team in one match.
const trMetrics={
  lineOut:['수비 라인 — 상대가 공을 가졌을 때','m',true,trShape('us','other','line'),trShape('them','other','line'),'각 팀이 공이 없을 때 자기 골문에서 수비 라인까지의 거리. 높을수록 앞에서 수비'],
  lineIn:['수비 라인 — 공을 가졌을 때','m',true,trShape('us','own','line'),trShape('them','own','line'),'각 팀이 공을 가졌을 때 자기 골문에서 수비 라인까지의 거리'],
  widthIn:['팀 폭 — 공을 가졌을 때','m',true,trShape('us','own','width'),trShape('them','own','width'),'가장 왼쪽과 오른쪽 선수 사이의 거리'],
  widthOut:['팀 폭 — 공이 없을 때','m',true,trShape('us','other','width'),trShape('them','other','width'),'낮을수록 좁게 모여 수비'],
  depthIn:['팀 깊이 — 공을 가졌을 때','m',true,trShape('us','own','depth'),trShape('them','own','depth'),'가장 뒤와 앞 선수 사이의 거리'],
  depthOut:['팀 깊이 — 공이 없을 때','m',true,trShape('us','other','depth'),trShape('them','other','depth'),'낮을수록 간격이 촘촘함'],
  ppda:['압박 강도 (PPDA)','',false,m=>m.us.ppda,m=>m.them.ppda,'게임의 값. 낮을수록 강하게 압박'],
  ball:['공을 가진 시간','%',true,m=>m.possession,m=>m.possession==null?null:100-m.possession,'위치로 계산한 추정값'],
  xg:['xG','',false,m=>m.xg,m=>m.xga,'경기 기록의 기대 득점']};
const trColumns=['lineIn','lineOut','widthIn','widthOut','depthIn','depthOut','ball','ppda'],trShort={lineIn:'라인 (우리 공)',lineOut:'라인 (상대 공)',widthIn:'폭 (우리 공)',widthOut:'폭 (상대 공)',depthIn:'깊이 (우리 공)',depthOut:'깊이 (상대 공)',ball:'공 가진 시간',ppda:'PPDA'};
const trGood=(m,key,f)=>trMetrics[key][2]&&m.partial?null:f(m),trMean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:null;
const trSpread=v=>{if(v.length<3)return null;const a=trMean(v);return Math.sqrt(v.reduce((s,x)=>s+(x-a)**2,0)/(v.length-1));};
const trText=(v,key)=>v==null?'—':v.toFixed(1)+(trMetrics[key]?.[1]==='%'?'%':''),trPlace=m=>m.venue==='home'?'홈':'원정';
const trName=m=>`${m.date} ${trPlace(m)} ${m.opponent||'상대'} ${m.goalsFor}-${m.goalsAgainst}`;
const trGroups={venue:trPlace,result:m=>m.result==='W'?'이긴 경기':'못 이긴 경기',tactic:m=>m.tactic?.trim()||'전술 미확인',competition:m=>m.competition||'대회 미확인'};
function anMode(trend){trOn=trend;for(const [k,on] of [['one',!trend],['trend',trend]]){$('an-mode-'+k).className=on?'secondary selected':'secondary';$('an-mode-'+k).setAttribute('aria-pressed',String(on));$('an-'+k).hidden=!on;}if(trend)loadTrend();}
async function loadTrend(){
  const seq=++trSeq,profile=selectedProfileId;if(trOf!==profile){trRows=null;$('tr-body').hidden=true;}
  if(!profile){$('tr-status').textContent='저장 파일을 먼저 선택하세요.';return;}
  if(!trRows)$('tr-status').textContent='저장된 경기를 모두 계산하는 중입니다…';
  try{
    const r=await fetch('/api/analysis/'+encodeURIComponent(profile)+'/trend'),body=await r.json();if(seq!==trSeq)return;
    if(!r.ok)throw new Error(body.error||'여러 경기 자료를 불러오지 못했습니다.');
    trRows=body.matches;trOf=profile;const ss=$('tr-season'),keep=ss.value,seasons=[...new Set(trRows.map(m=>m.season))].sort().reverse();ss.replaceChildren();
    for(const [v,t] of [...seasons.map(s=>[s,s]),...(seasons.length>1?[['','모든 시즌']]:[])]){const o=document.createElement('option');o.value=v;o.textContent=t;ss.append(o);}
    ss.value=seasons.includes(keep)?keep:seasons[0]||'';renderTrend();
  }catch(e){if(seq===trSeq){trRows=null;$('tr-body').hidden=true;$('tr-status').textContent=e.message;}}
}
function trChosen(){
  const season=$('tr-season').value,last=Number($('tr-last').value),list=trRows.filter(m=>(!season||m.season===season)&&(!$('tr-official').checked||m.official===true)&&(!$('tr-whole').checked||m.whole));
  return last?list.slice(-last):list;
}
function trCells(tr,values,head){for(const v of values){const c=document.createElement(head?'th':'td');c.textContent=String(v);tr.append(c);}return tr;}
function renderTrend(){
  if(!trRows)return;const list=trChosen();
  $('tr-status').textContent=!trRows.length?'선수 위치가 저장된 경기가 없습니다. 분석기를 켠 채 경기를 진행하면 경기가 끝난 뒤 여기에서 볼 수 있습니다.':!list.length?'조건에 맞는 경기가 없습니다.':`${list.length}경기 · 빠짐없이 기록된 경기 ${list.filter(m=>m.whole).length}개`;
  $('tr-body').hidden=!list.length;if(!list.length)return;
  renderTrendChart(list);
  const names=['묶음','경기',...trColumns.map(k=>trShort[k]),'득점','실점'];trCells(($('tr-group-head').replaceChildren(),$('tr-group-head')),names,true);
  const by=$('tr-group').value,groups=new Map();list.forEach((m,i)=>{const k=by==='recent'?(i>=list.length-5?'최근 5경기':'그 전'):trGroups[by](m);groups.set(k,[...(groups.get(k)||[]),m]);});
  const values=(rows,f)=>rows.map(f).filter(v=>v!=null),row=(name,rows,f,cls)=>{const tr=document.createElement('tr');tr.className=cls;return trCells(tr,[name,rows.length,...trColumns.map(k=>trText(f(values(rows,m=>trGood(m,k,trMetrics[k][3]))),k)),trText(f(rows.map(m=>m.goalsFor))),trText(f(rows.map(m=>m.goalsAgainst)))]);};
  $('tr-group-rows').replaceChildren(row('전체 평균',list,trMean,'main'),row('경기별 흔들림',list,trSpread,''),...[...groups].sort((a,b)=>b[1].length-a[1].length).map(([k,rows])=>row(k,rows,trMean,rows.length<3?'few':'')));
  trCells(($('tr-match-head').replaceChildren(),$('tr-match-head')),['경기','대회','전술',...trColumns.map(k=>trShort[k]),'xG','기록'],true);
  $('tr-match-rows').replaceChildren(...[...list].reverse().map(m=>{const tr=document.createElement('tr'),td=document.createElement('td'),b=document.createElement('button');b.type='button';b.className='an-name';b.textContent=trName(m);b.addEventListener('click',()=>trOpen(m));td.append(b);tr.append(td);
    return trCells(tr,[m.competition||'—',m.tactic?.trim()||'—',...trColumns.map(k=>trText(trMetrics[k][3](m),k)),m.xg==null?'—':`${m.xg.toFixed(2)}-${m.xga?.toFixed(2)??'—'}`,(m.partial?'▽ ':m.whole?'':'△ ')+Math.round(m.recorded*100)+'%']);}));
}
function renderTrendChart(list){
  const key=trMetrics[$('tr-metric').value]?$('tr-metric').value:'lineOut',[title,unit,,us,them,note]=trMetrics[key],svg=$('tr-chart'),step=46,left=46,h=280,top=16,bottom=h-44,w=Math.max(560,2*left+step*list.length),right=w-left,gap=(right-left)/list.length;
  $('tr-title').textContent=title+(unit?` (${unit})`:'');svg.replaceChildren();svg.setAttribute('viewBox',`0 0 ${w} ${h}`);svg.style.width=w+'px';
  const own=list.map(m=>trGood(m,key,us)),opp=list.map(m=>trGood(m,key,them)),all=[...own,...opp].filter(v=>v!=null),mean=trMean(own.filter(v=>v!=null));
  if(!all.length){$('tr-legend').replaceChildren();$('tr-read').textContent='이 항목의 자료가 없습니다.';return;}
  let lo=Math.min(...all),hi=Math.max(...all);const size=[1,2,5,10,20].find(s=>(hi-lo)/s<=5)||50;lo=Math.floor(lo/size)*size;hi=Math.ceil(hi/size)*size;if(hi===lo)hi+=size;
  const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top),x=i=>left+gap*(i+.5);
  for(let v=lo;v<=hi;v+=size)svg.append(liveSvg('line',{x1:left,x2:right,y1:y(v),y2:y(v),stroke:'#ffffff','stroke-opacity':.1}),liveSvg('text',{x:left-8,y:y(v)+4,'text-anchor':'end'},String(v)),liveSvg('text',{x:right+8,y:y(v)+4},String(v))); // both ends: a long chart scrolls
  svg.append(liveSvg('line',{x1:left,x2:right,y1:y(mean),y2:y(mean),stroke:anColors[0],'stroke-width':1.5,'stroke-dasharray':'5 5','stroke-opacity':.7,class:'tr-mean'}));
  // Matches are separate events: the line only guides the eye and stops where a value is missing.
  for(const [values,color] of [[opp,anColors[1]],[own,anColors[0]]]){
    values.forEach((v,i)=>{if(i&&v!=null&&values[i-1]!=null)svg.append(liveSvg('line',{x1:x(i-1),y1:y(values[i-1]),x2:x(i),y2:y(v),stroke:color,'stroke-width':2,'stroke-opacity':.45}));});
    values.forEach((v,i)=>{if(v!=null)svg.append(liveSvg('circle',{cx:x(i),cy:y(v),r:5,fill:list[i].whole?color:'#0e1a24',stroke:list[i].whole?'#0e1a24':color,'stroke-width':2,class:'tr-dot'}));});}
  const base=`${note} · 파선은 우리 평균 ${trText(mean,key)} · 점을 누르면 그 경기를 엽니다`;$('tr-read').textContent=base;
  list.forEach((m,i)=>{
    const text=`${trName(m)} · 우리 ${trText(own[i],key)} · 상대 ${trText(opp[i],key)}`+(m.partial?' · 공 자료가 전후반 한쪽뿐':m.whole?'':` · 기록 ${Math.round(m.recorded*100)}%`),g=liveSvg('g',{class:'tr-hit',tabindex:0,role:'button','aria-label':text});
    g.append(liveSvg('title',{},text),liveSvg('rect',{x:x(i)-gap/2,y:top-8,width:gap,height:h-top+4,fill:'transparent'}),liveSvg('text',{x:x(i),y:h-26,'text-anchor':'middle'},m.date.slice(5).replace('-','/')),liveSvg('text',{x:x(i),y:h-10,'text-anchor':'middle'},`${m.venue==='home'?'홈':'원'} ${m.goalsFor}-${m.goalsAgainst}`));
    const show=()=>{$('tr-read').textContent=text;},hide=()=>{$('tr-read').textContent=base;};g.addEventListener('mouseenter',show);g.addEventListener('focus',show);g.addEventListener('mouseleave',hide);g.addEventListener('blur',hide);
    g.addEventListener('click',()=>trOpen(m));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();trOpen(m);}});svg.append(g);});
  $('tr-legend').replaceChildren(...[['우리 팀',0],['상대 팀',1]].map(([t,i])=>{const s=document.createElement('span'),d=document.createElement('i');d.style.background=anColors[i];s.append(d,document.createTextNode(t));return s;}));
  $('tr-scroll').scrollLeft=w; // the latest match first
}
function trOpen(m){anSeason=m.season;anChoice=m.key;anMode(false);loadAnalysis();showTabTop('analysis');}
for(const [k,m] of Object.entries(trMetrics)){const o=document.createElement('option');o.value=k;o.textContent=m[0];$('tr-metric').append(o);}
$('an-mode-one').addEventListener('click',()=>anMode(false));$('an-mode-trend').addEventListener('click',()=>anMode(true));
for(const id of ['tr-season','tr-last','tr-official','tr-whole','tr-metric','tr-group'])$(id).addEventListener('change',renderTrend);
$('tr-ai').addEventListener('click',()=>{
  if(!trRows)return;const list=trChosen(),season=$('tr-season').value;$('tab-ai').click();if(aiController)return;reportSelect('auto');
  $('ai-question').value=`${season?season+' 시즌 ':''}최근 ${Math.min(40,list.length)}경기의 추세(fm_shape_trend${$('tr-official').checked?', 공식전만':''}: 폭, 깊이, 수비 라인, 압박)를 분석해 줘. 홈과 원정, 이긴 경기와 못 이긴 경기에서 반복되는 차이가 있는지, 우연으로 볼 수 있는 차이는 무엇인지, 전술에서 바꿔 볼 점을 알려 줘.`;
  if($('ai-question').focus)$('ai-question').focus();
});
const liveShotKinds={foot:'발',head:'머리',setPiece:'직접 세트피스'},liveShotOutcomes={goal:'득점',saved:'유효(선방)',off:'빗나감',blocked:'막힘'};
// Keep the collector's totals immutable. Zone order inside one update is not shot order.
function reviewLiveShots(m,side){
  const s=m.shots[side], rows=s.events.map(e=>({...e}));
  const sum=(a,f)=>a.reduce((v,e)=>v+f(e),0);
  const close=(a,b)=>Math.abs(a-b)<=0.00015;
  if(sum(rows,e=>e.count)!==s.shots || Math.abs(sum(rows,e=>e.expectedGoals)-s.expectedGoals)>.001)return rows;
  const remaining=(field,totals)=>{
    const left={...totals};
    for(const e of rows)if(e[field])left[e[field]]-=e.count;
    return Object.values(left).every(v=>Number.isInteger(v)&&v>=0)&&
      sum(rows,e=>e[field]?0:e.count)===Object.values(left).reduce((a,b)=>a+b,0)?left:null;
  };
  const results={goal:s.goals,saved:s.onTarget-s.goals,off:s.offTarget,blocked:s.blocked};
  const kinds=remaining('kind',{foot:s.foot,head:s.head,setPiece:s.setPiece});
  const left=remaining('outcome',results);
  const only=o=>o&&Object.keys(o).filter(k=>o[k]>0).length===1?Object.keys(o).find(k=>o[k]>0):null;
  const clock=e=>60*e.minute+e.second;
  const samples=(m.samples||[]).filter(q=>q.period!=='Penalties'&&Number.isInteger(q[side]?.TotalShots)&&Number.isFinite(q[side].ExpectedGoals));
  const monotone=samples.every((q,i)=>!i||(q[side].TotalShots>=samples[i-1][side].TotalShots&&q[side].ExpectedGoals>=samples[i-1][side].ExpectedGoals));
  const events=(m.events||[]).filter(e=>e.period!=='Penalties');
  const attempts=events.filter(e=>e.team===side&&/^Event(DefaultShot|Shot(MadeSure|Header|Volley|HalfVolley|Banana|FromDistance\w+|FromAngle\w+|HopeRightFoot|HopeLeftFoot|FreeKick))$/.test(e.event));
  const opponent=side==='home'?'away':'home';
  function afterAttempt(shot){
    const next=attempts.reduce((t,e)=>e.period===shot.period&&e.ts>shot.ts?Math.min(t,e.ts):t,Infinity);
    return events.filter(e=>e.period===shot.period&&e.ts>=shot.ts&&e.ts<next&&e.ts-shot.ts<=8&&clock(e)>=clock(shot)&&clock(e)<=clock(shot)+2);
  }
  // Only expand zone totals if every ordinal has a sample and there is exactly
  // one partition into zones. Repeated attempts in the same zone stay ordered.
  function splitZones(group,size,n,xg){
    const first=group[0];
    if(!monotone||size>6||!group.some(e=>e.count>1)||first.timing!=='teamStats'||
       first.period==='Before'||first.untilPeriod&&first.untilPeriod!==first.period||
       group.some(e=>e.kind||e.outcome)||new Set(group.map(e=>e.zone)).size!==group.length)return;
    const cuts=[];
    for(let k=0;k<=size;k++){
      const matches=samples.filter(q=>q.period===first.period&&q[side].TotalShots===n+k);
      if(!matches.length||matches.some(q=>!close(q[side].ExpectedGoals,matches[0][side].ExpectedGoals)))return;
      const q=matches[0];
      if(k&&clock(q)<=clock(cuts[k-1]))return;
      cuts.push(q);
    }
    if(!close(cuts[0][side].ExpectedGoals,xg)||!close(cuts[size][side].ExpectedGoals,xg+sum(group,e=>e.expectedGoals)))return;
    const delta=cuts.slice(1).map((q,k)=>q[side].ExpectedGoals-cuts[k][side].ExpectedGoals);
    if(delta.some(d=>d<=0||d>1))return;
    const slots=group.map(()=>[]),solutions=[];
    function place(k){
      if(solutions.length>1)return;
      if(k===size){
        solutions.push(slots.map(ids=>ids.slice()));
        return;
      }
      group.forEach((zone,z)=>{
        const ids=slots[z];
        if(ids.length>=zone.count)return;
        ids.push(k);
        if(ids.length<zone.count||close(sum(ids,id=>delta[id]),zone.expectedGoals))place(k+1);
        ids.pop();
      });
    }
    place(0);
    if(solutions.length!==1)return;
    const out=[];
    for(const [z,ids] of solutions[0].entries()){
      const zone=group[z];
      let rest=zone.expectedGoals;
      for(const id of ids){
        // Keep the original four-decimal zone total, including rounding residue.
        const value=ids.at(-1)===id?rest:Math.round(delta[id]*10000)/10000;
        if(value<0||!close(value,delta[id]))return;
        rest-=value;
        out[id]={...zone,count:1,expectedGoals:value,review:'개별 xG 증감과 구역 합계 일치',statTime:cuts[id+1]};
      }
    }
    return out;
  }
  const boundaries=new Set();
  const linked=new Map(), proposed=new Map(), order=[], targetBands=[];
  let n=0,xg=0;
  for(let i=0;i<rows.length;){
    const first=rows[i], key=e=>[e.period,e.minute,e.second,e.untilPeriod,e.untilMinute,e.untilSecond,e.timing].join('/');
    let j=i+1;
    while(j<rows.length&&key(rows[j])===key(first))j++;
    let group=rows.slice(i,j);
    const size=sum(group,e=>e.count),split=splitZones(group,size,n,xg);
    if(split){
      rows.splice(i,j-i,...split);
      group=split;j=i+size;
    }
    boundaries.add(j);
    // An intermediate cumulative sample can separate even reversed zone rows.
    if(monotone&&first.timing==='teamStats'&&size<=6&&group.every(e=>e.count===1)&&first.period!=='Before'){
      const cuts=new Map([[0,[]],[size,group]]);
      for(const q of samples){
        const k=q[side].TotalShots-n;
        if(k<=0||k>=size||q.period!==first.period)continue;
        if(split){cuts.set(k,group.slice(0,k));continue;}
        const options=[];
        for(let mask=1;mask<(1<<size);mask++){
          const part=group.filter((e,b)=>mask&(1<<b));
          if(part.length===k&&close(sum(part,e=>e.expectedGoals),q[side].ExpectedGoals-xg))options.push(part);
        }
        if(options.length===1)cuts.set(k,options[0]);
      }
      if(cuts.size===size+1){
        const sorted=group.map((_,k)=>cuts.get(k+1).find(e=>!cuts.get(k).includes(e)));
        if(new Set(sorted).size===size&&sorted.every(Boolean)){
          order.push([i,sorted]);
          sorted.forEach((_,k)=>boundaries.add(i+k+1));
        }
      }
      for(let k=0;k<size;k++){
        const a=cuts.get(k),b=cuts.get(k+1);
        if(!a||!b||!a.every(e=>b.includes(e)))continue;
        const row=b.find(e=>!a.includes(e)),before=xg+sum(a,e=>e.expectedGoals);
        const end=samples.findIndex(q=>q.period===first.period&&q[side].TotalShots===n+k+1&&close(q[side].ExpectedGoals,before+row.expectedGoals));
        if(end<1)continue;
        const hi=samples[end],lo=samples.slice(0,end).find(q=>q.period===hi.period&&q[side].TotalShots===n+k&&close(q[side].ExpectedGoals,before));
        if(!lo||clock(hi)<=clock(lo))continue;
        const target=hi[side].ShotsOnTarget-lo[side].ShotsOnTarget;
        if(!Number.isInteger(hi[side].ShotsOnTarget)||!Number.isInteger(lo[side].ShotsOnTarget))continue;
        let candidates=attempts.filter(e=>e.period===hi.period&&clock(e)>=clock(lo)&&clock(e)<=clock(hi)&&
          clock(e)>=clock(first)-120&&clock(e)<=(first.untilMinute!=null?first.untilMinute*60+first.untilSecond:clock(first))+3);
        // A defender block can exclude a rebound from an on-target match.
        if(target===1&&candidates.length>1)candidates=candidates.filter(a=>
          !afterAttempt(a).some(e=>e.team===opponent&&e.event==='EventBlockShot'&&e.ts-a.ts<=2));
        if(candidates.length!==1)continue;
        const shot=candidates[0],uid=shot.players?.[0],keeper=shot.players?.[1];
        const players=(m.players||[]).filter(p=>p.uid===uid);
        if(!uid||players.length!==1||players[0].team!==(side==='home'?0:1))continue;
        const follow=afterAttempt(shot);
        const outcomes=new Set();
        for(const e of follow){
          if(e.team===side&&e.players?.[0]===uid){
            if(e.event==='EventGoalScored')outcomes.add('goal');
            if(/^Event(Shot|Header)(JustWide|JustOver|WellWide|WellOver|Wide|Over)$/.test(e.event))outcomes.add('off');
          }
          if(e.team===opponent&&e.event==='EventBlockShot'&&e.ts-shot.ts<=2)outcomes.add('blocked');
          if(e.team===opponent&&keeper&&e.players?.[0]===keeper&&/^Event(Goalkeeper(Held|TippedWide|TippedWideUsingFeet|Parry)|GoodSaveTipped(Over|Wide))$/.test(e.event))outcomes.add('saved');
        }
        if(outcomes.size!==1||follow.some(e=>e.event==='EventIllegalGoalScored'))continue;
        const [result]=outcomes;
        if(target!==(['off','blocked'].includes(result)?0:1)||(row.outcome&&row.outcome!==result))continue;
        if(!linked.has(shot))linked.set(shot,[]);
        linked.get(shot).push({row,result,player:players[0]});
      }
    }
    n+=size;xg+=sum(group,e=>e.expectedGoals);i=j;
  }
  for(const [shot,links] of linked)if(links.length===1){
    const [{row,result,player}]=links;
    if(!proposed.has(row))proposed.set(row,[]);
    proposed.get(row).push({shot,result,player});
  }
  const need={},batchNeed={},batchKey=(e,r)=>e.batch.from+'/'+r;
  for(const [row,links] of proposed)if(!row.outcome&&links.length===1){
    const r=links[0].result;need[r]=(need[r]||0)+1;
    if(row.batch)batchNeed[batchKey(row,r)]=(batchNeed[batchKey(row,r)]||0)+1;
  }
  for(const [row,links] of proposed){
    if(links.length!==1)continue;
    const [{shot,result,player}]=links;
    if(!row.outcome&&(!left||need[result]>left[result]))continue;
    if(!row.outcome&&row.batch&&batchNeed[batchKey(row,result)]>row.batch[{goal:'goals'}[result]||result])continue;
    row.review=(row.review?row.review+' · ':'')+'팀 통계·xG·경기 이벤트 일치';
    row.shooter=player.name||player.shirtName||player.billboardName;
    row.minute=shot.minute;row.second=shot.second;row.untilMinute=null;
    row.outcome=result;
  }
  for(const [start,sorted] of order)rows.splice(start,sorted.length,...sorted);
  // Plugin 1.5.6: result and kind totals of one map update. What is left after the linked shots, if of one sort, is certain.
  const batches=new Map();
  for(const e of rows)if(e.batch){if(!batches.has(e.batch.from))batches.set(e.batch.from,[]);batches.get(e.batch.from).push(e);}
  for(const list of batches.values()){
    const b=list[0].batch;if(sum(list,e=>e.count)!==b.count)continue;
    for(const [field,totals] of [['outcome',{goal:b.goals,saved:b.saved,off:b.off,blocked:b.blocked}],['kind',{foot:b.foot,head:b.head,setPiece:b.setPiece}]]){
      for(const e of list)if(e[field])totals[e[field]]-=e.count;
      const value=Object.values(totals).every(v=>v>=0)?only(totals):null;
      if(value)for(const e of list)if(!e[field]){e[field]=value;if(!e.review?.includes('묶음 합계'))e.review=(e.review?e.review+' · ':'')+'묶음 합계 대조';}
    }
  }
  // Exact cumulative boundaries only. A mixed block never assigns a result by zone order.
  let total=0,expected=0,from=0,targets=0;
  if(monotone&&left)for(let i=0;i<rows.length;i++){
    const e=rows[i];total+=e.count;expected+=e.expectedGoals;
    if(!boundaries.has(i+1))continue;
    const stats=samples.find(q=>q[side].TotalShots===total&&close(q[side].ExpectedGoals,expected))?.[side];
    if(!Number.isInteger(stats?.ShotsOnTarget))continue;
    const band=rows.slice(from,i+1),unknown=band.filter(v=>!v.outcome);
    const on=stats.ShotsOnTarget-targets-sum(band,v=>['goal','saved'].includes(v.outcome)?v.count:0);
    const count=sum(unknown,v=>v.count);
    if(count&&on===count)targetBands.push(...unknown);
    targets=stats.ShotsOnTarget;from=i+1;
  }
  const residual=remaining('outcome',results);
  if(residual?.goal===0&&sum(targetBands,e=>e.count)<=residual.saved){
    for(const e of targetBands){e.outcome='saved';e.review=(e.review?e.review+' · ':'')+'유효 슈팅 증감과 득점 합계 대조';}
  }
  const sameKind=only(kinds),sameResult=only(remaining('outcome',results));
  for(const e of rows){
    if(e.statTime){
      if(!e.shooter){e.minute=e.statTime.minute;e.second=e.statTime.second;e.untilMinute=null;}
      delete e.statTime;
    }
    if((!e.kind&&sameKind)||(!e.outcome&&sameResult)){
      e.review=e.review?e.review+' · 팀 합계 대조':'팀 합계 대조';
      e.kind ||= sameKind;e.outcome ||= sameResult;
    }
  }
  return rows;
}
function renderLiveShots(m,t){
  const box=$('live-shots');if(!m.shots){box.hidden=true;return;}box.hidden=false;
  for(const [side,name] of [['home',t.home],['away',t.away]]){
    const s=m.shots[side];
    const late=s.late;
    $(`live-shots-${side}-total`).textContent=`${name}: 시도 ${s.shots+(late?.count||0)} · xG ${(s.expectedGoals+(late?.expectedGoals||0)).toFixed(2)} · 득점 ${s.goals+(late?.outcome==='goal'?1:0)} · 유효 ${s.onTarget+(late?.onTarget||0)} · 빗나감 ${s.offTarget} · 막힘 ${s.blocked} · 발 ${s.foot} · 머리 ${s.head} · 직접 세트피스 ${s.setPiece}`;
    const reviewed=reviewLiveShots(m,side);
    const total=$(`live-shots-${side}-total`);
    for(const [field,labels,counts] of [
      ['kind',liveShotKinds,{foot:s.foot,head:s.head,setPiece:s.setPiece}],
      ['outcome',liveShotOutcomes,{goal:s.goals,saved:s.onTarget-s.goals,off:s.offTarget,blocked:s.blocked}]
    ]){
      for(const e of reviewed)if(e[field])counts[e[field]]-=e.count;
      const rest=reviewed.reduce((n,e)=>n+(e[field]?0:e.count),0);
      if(rest&&Object.values(counts).every(n=>n>=0)&&Object.values(counts).reduce((a,b)=>a+b,0)===rest)
        total.textContent+=' · '+(field==='kind'?'종류':'결과')+' 미배정 '+rest+'개 ('+Object.entries(counts).filter(([,n])=>n).map(([k,n])=>labels[k]+' '+n).join(', ')+')';
    }
    const rows=reviewed.map(e=>{const tr=document.createElement('tr');if(e.outcome==='goal')tr.className='lead';
      const mm=(m,sec)=>`${m}:${String(sec??0).padStart(2,'0')}`,when=e.period==='Before'||e.minute==null?'시작 전':mm(e.minute,e.second)+(e.untilMinute!=null?'~'+mm(e.untilMinute,e.untilSecond):'')+(e.timing==='shotMap'?' *':'');
      const kind=e.count>1?`${e.count}개 합계`+(e.kind?' · '+liveShotKinds[e.kind]:''):(liveShotKinds[e.kind]||'구분 안 됨'),res=liveShotOutcomes[e.outcome]||'구분 안 됨';
      if(e.review)tr.title=e.review+' · xG '+e.expectedGoals.toFixed(4);
      for(const v of [when+(e.review?' †':''),kind,e.expectedGoals.toFixed(2),res+(e.shooter?' · '+e.shooter:'')]){const td=document.createElement('td');td.textContent=v;tr.append(td);}return tr;});
    // 0.50.1: a last shot the game's shot map never took over; count and xG come from the team statistics.
    if(late){
      total.textContent+=` · 막판 슈팅 ${late.count}개는 슈팅맵 미반영(팀 통계로 보충, 빗나감·막힘·종류 합계 제외)`;
      const tr=document.createElement('tr'),p=(m.players||[]).find(p=>p.uid===late.uid),who=p&&(p.name||p.shirtName||p.billboardName);
      if(late.outcome==='goal')tr.className='lead';tr.title='팀 통계와 슈팅맵의 차이 · xG '+late.expectedGoals.toFixed(4);
      const res=late.count>1?`유효 ${late.onTarget}`:liveShotOutcomes[late.outcome]||(late.onTarget?'구분 안 됨':'빗나감 또는 막힘');
      for(const v of [(late.minute==null?'경기 막판':`${late.minute}:${String(late.second??0).padStart(2,'0')}`)+' †',late.count>1?`${late.count}개 합계`:'구분 안 됨',late.expectedGoals.toFixed(2),res+(who?' · '+who:'')]){const td=document.createElement('td');td.textContent=v;tr.append(td);}
      rows.push(tr);
    }
    if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=4;td.textContent='슈팅 없음';tr.append(td);rows.push(tr);}
    $(`live-shots-${side}`).replaceChildren(...rows);
  }
}
function renderLiveChart(samples){
  const c=$('live-chart');c.replaceChildren();const W=420,L=30,R=410,top1=10,h1=120,top2=160,h2=80;
  const pts=samples.filter(s=>s.home.ExpectedGoals!=null||s.home.TotalPossession!=null);const maxMin=Math.max(90,...pts.map(s=>s.matchSeconds/60));
  const x=s=>L+(R-L)*(s.matchSeconds/60)/maxMin;const maxXg=Math.max(1,...pts.map(s=>Math.max(s.home.ExpectedGoals||0,s.away.ExpectedGoals||0)));
  c.append(liveSvg('rect',{x:L,y:top1,width:R-L,height:h1,fill:'none',stroke:'#29404f'}),liveSvg('rect',{x:L,y:top2,width:R-L,height:h2,fill:'none',stroke:'#29404f'}));
  for(const m of [45,90])c.append(liveSvg('line',{x1:L+(R-L)*m/maxMin,x2:L+(R-L)*m/maxMin,y1:top1,y2:top2+h2,stroke:'#29404f','stroke-dasharray':'3 3'}),liveSvg('text',{x:L+(R-L)*m/maxMin,y:top2+h2+14,fill:'#91aabd','font-size':10,'text-anchor':'middle'},m+"'"));
  c.append(liveSvg('text',{x:L-4,y:top1+8,fill:'#91aabd','font-size':10,'text-anchor':'end'},maxXg.toFixed(1)),liveSvg('text',{x:L-4,y:top1+h1,fill:'#91aabd','font-size':10,'text-anchor':'end'},'0'));
  const line=(get,y0,hh,max,color)=>{const p=pts.filter(s=>get(s)!=null).map(s=>`${x(s).toFixed(1)},${(y0+hh-hh*Math.min(get(s),max)/max).toFixed(1)}`);if(p.length>1)c.append(liveSvg('polyline',{points:p.join(' '),fill:'none',stroke:color,'stroke-width':2}));};
  line(s=>s.home.ExpectedGoals,top1,h1,maxXg,'#5aa9ff');line(s=>s.away.ExpectedGoals,top1,h1,maxXg,'#ff9f5a');
  c.append(liveSvg('line',{x1:L,x2:R,y1:top2+h2/2,y2:top2+h2/2,stroke:'#3d586b','stroke-dasharray':'2 3'}),liveSvg('text',{x:L-4,y:top2+h2/2+3,fill:'#91aabd','font-size':10,'text-anchor':'end'},'50'));
  line(s=>s.home.TotalPossession,top2,h2,100,'#5aa9ff');
}
function renderLivePitch(samples){
  const p=$('live-pitch');p.replaceChildren();
  p.append(liveSvg('rect',{x:0,y:0,width:105,height:68,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),liveSvg('line',{x1:52.5,x2:52.5,y1:0,y2:68,stroke:'#cfe8d6','stroke-width':.4}),liveSvg('circle',{cx:52.5,cy:34,r:9.15,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),
    liveSvg('rect',{x:0,y:13.84,width:16.5,height:40.32,fill:'none',stroke:'#cfe8d6','stroke-width':.4}),liveSvg('rect',{x:88.5,y:13.84,width:16.5,height:40.32,fill:'none',stroke:'#cfe8d6','stroke-width':.4}));
  const s=[...samples].reverse().find(x=>x.positions);$('live-pos-time').textContent=s?`(${s.minute}:${String(s.second).padStart(2,'0')})`:'(아직 없음)';if(!s)return;
  for(const pl of s.positions.players){if(Math.abs(pl.x)>35.5)continue;const cx=pl.z+52.5,cy=pl.x+34;
    p.append(liveSvg('circle',{cx,cy,r:1.8,fill:pl.team===0?'#5aa9ff':'#ff9f5a',stroke:'#0b131b','stroke-width':.3}),liveSvg('text',{x:cx,y:cy+.9,fill:'#0b131b','font-size':2.2,'text-anchor':'middle','font-weight':700},String(pl.number)));}
  const b=s.positions.ball;p.append(liveSvg('circle',{cx:b[2]+52.5,cy:b[0]+34,r:.9,fill:'#ffffff'}));
}

// 0.54.0 player search: every player of the loaded game, collected only by its own button (newest scan per file).
var playersLoaded=null,playersPage=0,playersSerial=0,playersQuery=null,playersBusy=false;
const playerPositions=[['GK','골키퍼'],['DL','왼쪽 수비'],['DC','중앙 수비'],['DR','오른쪽 수비'],['WBL','왼쪽 윙백'],['WBR','오른쪽 윙백'],['DM','수비형 미드필더'],['ML','왼쪽 미드필더'],['MC','중앙 미드필더'],['MR','오른쪽 미드필더'],['AML','왼쪽 공격형'],['AMC','중앙 공격형'],['AMR','오른쪽 공격형'],['ST','공격수']];
const playerAttributes={crossing:'크로스',dribbling:'드리블',finishing:'골 결정력',heading:'헤더',longShots:'중거리 슛',marking:'일대일 마크',passing:'패스',penaltyTaking:'페널티킥',tackling:'태클',firstTouch:'퍼스트 터치',technique:'개인기',corners:'코너킥',longThrows:'장거리 스로인',freeKicks:'프리킥',
  offTheBall:'오프 더 볼',vision:'시야',anticipation:'예측력',decisions:'판단력',positioning:'위치 선정',flair:'천재성',teamwork:'팀워크',workRate:'활동량',leadership:'리더십',bravery:'대담성',aggression:'적극성',determination:'승부욕',composure:'침착성',concentration:'집중력',
  acceleration:'가속도',pace:'주력',strength:'몸싸움',stamina:'지구력',jumpingReach:'점프 거리',balance:'균형감각',agility:'민첩성',naturalFitness:'타고난 체력',
  handling:'볼 핸들링',aerialReach:'공중 장악력',commandOfArea:'페널티 박스 장악력',communication:'수비 조율',kicking:'골킥',throwing:'공 던지기',oneOnOnes:'일대일 방어',reflexes:'반사 신경',eccentricity:'기행',rushingOut:'돌진 빈도',punchingTendency:'펀칭 빈도',...hiddenLabels};
const playerSorts=[['pa','PA'],['ca','CA'],['growth','성장 여지 (PA−CA)'],['age','나이'],['value','몸값'],['wage','주급'],['contract','계약 만료일'],['rating','평균 평점'],['goals','골'],['assists','도움'],['minutes','출전 시간'],['name','이름']];
const playerSquad=kind=>kind==null||kind===0?'':({10:'U21',11:'U19',12:'U18'}[kind]||'하부 팀');
let playerPicked=new Set(),playerAttrs=[];
function playerOption(select,value,text){const o=document.createElement('option');o.value=value;o.textContent=text;select.append(o);}
function playersSetup(){
  for(const [key,label] of playerPositions){const b=document.createElement('button');b.type='button';b.className='chip';b.textContent=key;b.title=label;
    b.addEventListener('click',()=>{if(playerPicked.has(key))playerPicked.delete(key);else playerPicked.add(key);b.className=playerPicked.has(key)?'chip on':'chip';});b.positionKey=key;$('ps-positions').append(b);}
  for(const [key,label] of Object.entries(playerAttributes))playerOption($('ps-attr'),key,label);
  for(const [key,label] of playerSorts)playerOption($('ps-sort'),key,label);
  for(const [key,label] of Object.entries(playerAttributes))playerOption($('ps-sort'),key,label);
  $('ps-sort').value='pa';$('ps-order').value='desc';
}
function playersAttrChips(){$('ps-attrs').replaceChildren();for(const a of playerAttrs){const b=document.createElement('button');b.type='button';b.className='chip on';b.title='누르면 조건을 지웁니다';b.textContent=`${playerAttributes[a.key]} ${a.value} ${a.op==='>='?'이상':'이하'} ✕`;b.addEventListener('click',()=>{playerAttrs=playerAttrs.filter(x=>x!==a);playersAttrChips();});$('ps-attrs').append(b);}}
function playersControls(ready){$('players-collect').disabled=playersBusy;$('ps-search').disabled=playersBusy||!ready;}
function playersClear(message){playersQuery=null;$('ps-rows').replaceChildren();$('ps-head').replaceChildren();$('ps-count').hidden=true;$('ps-page').textContent='';$('ps-prev').disabled=$('ps-next').disabled=true;$('players-message').textContent=message;}
async function playersLoad(){
  const id=selectedProfileId,serial=++playersSerial;playersLoaded=id;playersClear('저장된 선수 자료를 확인하는 중입니다…');playersControls(false);
  if(!id){$('players-message').textContent='먼저 1군을 수집해 주세요.';return;}
  try{
    const info=await request('/api/players/'+encodeURIComponent(id));if(serial!==playersSerial||id!==selectedProfileId)return;
    $('players-message').textContent=`게임 날짜 ${info.gameDate} · ${info.playerCount.toLocaleString('ko-KR')}명 · 수집 ${time(info.capturedAtUtc)}${info.skipped?` · 읽지 못한 선수 ${info.skipped}명`:''}`;
    for(const [box,list] of [['ps-leagues',info.leagues],['ps-nations',info.nations]]){$(box).replaceChildren();for(const o of list||[])playerOption($(box),o.name,o.count.toLocaleString('ko-KR')+'명');}
    playersControls(true);await playersSearch(0);
  }catch(error){if(serial!==playersSerial)return;$('players-message').textContent=error.message+' "전체 선수 수집·저장"을 누르면 약 10초 동안 게임에서 읽습니다.';}
}
function playersReadForm(){
  const q={name:$('ps-name').value,club:$('ps-club').value,league:$('ps-league').value,nation:$('ps-nation').value,minAge:$('ps-min-age').value,maxAge:$('ps-max-age').value,minCa:$('ps-min-ca').value,maxCa:$('ps-max-ca').value,minPa:$('ps-min-pa').value,maxPa:$('ps-max-pa').value,
    contractBefore:$('ps-contract').value,contract:$('ps-contract-state').value,foot:$('ps-foot').value,status:$('ps-status').value,position:[...playerPicked].join(','),attributes:playerAttrs.map(a=>a.key+a.op+a.value).join(','),includeOwn:$('ps-own').checked?'true':'false',sort:$('ps-sort').value,order:$('ps-order').value};
  const won=(field,unit,round)=>{const n=Number($(field).value);return $(field).value!==''&&Number.isFinite(n)&&n>=0?String(round(n*unit/krwPerGbp)):'';};
  q.minValue=won('ps-min-value',1e8,Math.ceil);q.maxValue=won('ps-max-value',1e8,Math.floor);q.maxWage=won('ps-max-wage',1e4,Math.floor);
  return Object.fromEntries(Object.entries(q).filter(([,v])=>v!=null&&String(v).trim()!==''));
}
async function playersSearch(page,keep){
  const id=selectedProfileId,serial=++playersSerial;if(!id)return;
  if(!keep)playersQuery=playersReadForm();const query=playersQuery;
  try{
    const result=await request('/api/players/'+encodeURIComponent(id)+'/search?'+Object.entries({...query,offset:page*50,limit:50}).map(([k,v])=>k+'='+encodeURIComponent(v)).join('&'));
    if(serial!==playersSerial||id!==selectedProfileId)return;
    playersPage=page;playersRender(result,query);
  }catch(error){if(serial!==playersSerial)return;$('ps-count').hidden=false;$('ps-count').className='notice error';$('ps-count').textContent=error.message;}
}
function playersRender(result,query){
  const extra=Object.keys(result.players[0]?.shown||{});
  $('ps-count').hidden=false;$('ps-count').className='notice';$('ps-count').textContent=result.total?`조건에 맞는 선수 ${result.total.toLocaleString('ko-KR')}명`:'조건에 맞는 선수가 없습니다. 조건을 줄여 보세요.';
  $('ps-head').replaceChildren();$('ps-rows').replaceChildren();
  const heads=[['선수','name'],['나이','age'],['포지션'],['CA','ca'],['PA','pa'],...extra.map(k=>[playerAttributes[k]||k,k]),['구단','club'],['리그','league'],['국적','nation'],['몸값 예상치','value'],['주급','wage'],['계약 만료','contract'],['경기','apps'],['골','goals'],['도움','assists'],['평점','rating'],['상태']];
  for(const [label,key] of heads){const th=document.createElement('th');th.textContent=label+(key&&query.sort===key?(query.order==='asc'?' ▲':' ▼'):'');
    if(key){th.className='sortable';th.title='누르면 이 기준으로 정렬합니다';th.addEventListener('click',()=>{const order=playersQuery.sort===key&&playersQuery.order==='desc'?'asc':'desc';playersQuery={...playersQuery,sort:key,order};$('ps-sort').value=key;$('ps-order').value=order;playersSearch(0,true);});}$('ps-head').append(th);}
  for(const p of result.players){
    const tr=document.createElement('tr');tr.className='clickable';tr.tabIndex=0;tr.title='클릭하면 선수 상세 창이 열립니다';const open=()=>playersOpen(p.personUid);tr.addEventListener('click',open);tr.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){if(e.preventDefault)e.preventDefault();open();}});
    const squad=playerSquad(p.squadKind),status=[p.own?'우리 구단':'',p.loanClub?`임대 중 · ${p.loanClub}`:'',p.injury?`부상 · ${p.injury}`:''].filter(Boolean).join(' / ');
    for(const value of [p.name,p.age==null?'—':String(p.age),p.positions.join(' · ')||'—',String(p.currentAbility),String(p.potentialAbility),...extra.map(k=>p.shown[k]==null?'—':String(p.shown[k])),p.club?p.club+(squad&&!p.loanClub?` (${squad})`:''):'소속 없음',p.league||'—',p.nation||'—',p.valueGbp==null?'—':krw(p.valueGbp),p.wageGbp==null?'—':krw(p.wageGbp),p.contractUntil||'—',p.apps==null?'—':String(p.apps),p.goals==null?'—':String(p.goals),p.assists==null?'—':String(p.assists),p.rating==null?'—':p.rating.toFixed(2),status||'—']){const td=document.createElement('td');td.textContent=value;tr.append(td);}
    $('ps-rows').append(tr);
  }
  const pages=Math.max(1,Math.ceil(result.total/50));$('ps-page').textContent=result.total?`${playersPage+1} / ${pages.toLocaleString('ko-KR')}쪽`:'';$('ps-prev').disabled=playersPage<=0;$('ps-next').disabled=playersPage+1>=pages;
}
async function playersOpen(uid){
  const id=selectedProfileId;
  try{const player=await request('/api/players/'+encodeURIComponent(id)+'/player/'+encodeURIComponent(uid));if(id!==selectedProfileId||player.personUid!==uid)return;
    $('player-picker').hidden=true;renderDetails(player);const d=$('player-dialog');if(d.showModal&&!d.open)d.showModal();}
  catch(error){$('ps-count').hidden=false;$('ps-count').className='notice error';$('ps-count').textContent=error.message;}
}
function playerSearchInfo(player){
  const p=player.search,pref=player.preferences,l=pref?.leftFoot,r=pref?.rightFoot,squad=playerSquad(p.squadKind);
  for(const text of pref?.traits?.length?pref.traits:['없음']){const li=document.createElement('li');li.textContent=text;$('preferred-moves').append(li);}
  const rows=[['국적',p.nation||'미확인'],['나이',p.age==null?'미확인':`${p.age}세 (${p.birthDate})`],['구단',p.club||'소속 없음'],['리그',p.league||'—'],['현재 팀',p.loanClub?`${p.loanClub} 임대${p.loanUntil?` (~${p.loanUntil})`:''}`:p.club?squad||'1군':'—'],['신장',p.heightCm==null?'미확인':p.heightCm+' cm'],['몸값 예상치',p.valueGbp==null?'—':krw(p.valueGbp)],['급료',p.wageGbp==null?'—':krw(p.wageGbp)+' / 주'],['계약 만료일',p.contractUntil||'—'],
    ['부상',p.injury?p.injury+(p.injuryReturn?` (복귀 예상 ${p.injuryReturn})`:''):'없음'],['주발',l==null||r==null?'미확인':l===r?'양발 (동일)':l>r?'왼발':'오른발'],['발 능력 (1–20)',`왼발 ${l??'—'} / 오른발 ${r??'—'}`],['이번 시즌',p.apps?`${p.apps}경기 ${p.goals}골 ${p.assists}도움${p.rating==null?'':' · 평점 '+p.rating.toFixed(2)}`:'출전 없음'],['자료 날짜',player.gameDate]];
  for(const [name,text] of rows){const item=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=text;item.append(dt);item.append(dd);$('player-info-fields').append(item);}
}
playersSetup();
$('players-form').addEventListener('submit',e=>{if(e?.preventDefault)e.preventDefault();playersSearch(0);});
$('ps-prev').addEventListener('click',()=>playersSearch(playersPage-1,true));$('ps-next').addEventListener('click',()=>playersSearch(playersPage+1,true));
$('ps-attr-add').addEventListener('click',()=>{const key=$('ps-attr').value,op=$('ps-attr-op').value||'>=',value=Number($('ps-attr-value').value);if(!playerAttributes[key]||!Number.isInteger(value)||value<1||value>20)return;playerAttrs=[...playerAttrs.filter(a=>a.key!==key||a.op!==op),{key,op,value}].slice(-12);playersAttrChips();});
$('ps-reset').addEventListener('click',()=>{for(const id of ['ps-name','ps-club','ps-league','ps-nation','ps-min-age','ps-max-age','ps-min-ca','ps-max-ca','ps-min-pa','ps-max-pa','ps-min-value','ps-max-value','ps-max-wage','ps-contract','ps-contract-state','ps-foot','ps-status'])$(id).value='';$('ps-own').checked=false;$('ps-sort').value='pa';$('ps-order').value='desc';playerAttrs=[];playersAttrChips();playerPicked=new Set();for(const b of $('ps-positions').children)b.className='chip';if(playersQuery)playersSearch(0);});
$('players-collect').addEventListener('click',async()=>{
  if(playersBusy)return;playersBusy=true;playersControls(false);$('players-message').textContent='게임에서 전체 선수를 읽는 중입니다. 약 10초 걸립니다…';
  try{const done=await request('/api/players/collect',{method:'POST',headers:{'X-FM27-Action':'collect'}});playersBusy=false;
    if(done.profileId!==selectedProfileId){playersControls(playersQuery!=null);$('players-message').textContent=done.message+' 다른 저장 파일의 자료입니다. 위에서 그 파일을 선택하면 볼 수 있습니다.';return;}
    loadFresh(selectedProfileId);await playersLoad();}
  catch(error){playersBusy=false;playersControls(playersQuery!=null);$('players-message').textContent=error.message;}
});
