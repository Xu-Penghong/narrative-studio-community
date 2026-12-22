"""Compile model-selected state deltas against immutable project history."""
import copy
import re


def check(condition, message):
    if not condition:
        raise ValueError(message)


def rows(value, label):
    check(isinstance(value, list) and len(value) <= 500, label + '必须为数组，最多500项')
    return value


def evidence_reader(p):
    prose, units = p.get('prose'), p.get('evidenceUnits')
    check(isinstance(prose, str) and prose.strip(), '固定正文必须为非空文本')
    check(isinstance(units, list) and 0 < len(units) <= 500, '证据目录无效')
    check(all(isinstance(u, dict) and isinstance(u.get('id'), str) and u['id'] and
              isinstance(u.get('text'), str) and u['text'] and u['text'] in prose for u in units), '证据目录必须逐字来自固定正文')
    by_unit = {u['id']: u['text'] for u in units}
    check(len(by_unit) == len(units), '证据目录编号不能重复')

    def quote(uid):
        check(isinstance(uid, str) and uid in by_unit, '证据编号不属于本章正文：' + str(uid))
        return by_unit[uid]

    return quote


def compile_inventory(inventory, p, literal_names=False):
    """Compile one model-selected inventory without constructing story fields."""
    check(isinstance(inventory, dict) and set(inventory) == {'characterId', 'inventoryDecisions', 'newPossessions'}, '人物物品仅包含characterId/inventoryDecisions/newPossessions')
    cid = p.get('characterId')
    ids = p.get('characterIds')
    check(isinstance(ids, list) and all(isinstance(registered, str) for registered in ids), 'characterIds必须为当前项目人物ID数组')
    check(isinstance(cid, str) and cid and cid == inventory.get('characterId') and cid in ids, '库存目标人物必须与模型人物一致且属于当前项目：' + str(cid))
    quote = evidence_reader(p)
    previous = p.get('previousSnapshots') or {}
    check(isinstance(previous, dict), '前章状态必须为对象')
    previous_people = rows(previous.get('characters', []), '前章characters')
    check(all(isinstance(person, dict) for person in previous_people), '前章人物状态必须为对象')
    owners = [person for person in previous_people if person.get('characterId') == cid]
    check(len(owners) <= 1, '前章库存人物重复，不能确定物品编号')
    old_names = rows(owners[0].get('possessions', []) if owners else [], '前章possessions')
    check(all(isinstance(name, str) and name.strip() for name in old_names), '前章持有物名称无效')
    old_items = {cid + ':' + str(i + 1): name for i, name in enumerate(old_names)}
    seen, possessions, changes = set(), [], []
    for decision in rows(inventory.get('inventoryDecisions'), 'inventoryDecisions'):
        check(isinstance(decision, dict) and set(decision) == {'itemId', 'custody', 'evidenceId'}, '物品去向仅包含itemId/custody/evidenceId')
        iid, custody = decision.get('itemId'), decision.get('custody')
        check(isinstance(iid, str) and iid in old_items and iid not in seen, '物品编号未知或重复：' + str(iid))
        check(custody in ('kept', 'transferred', 'lost', 'used_up'), '物品去向无效')
        seen.add(iid)
        evidence = quote(decision.get('evidenceId')) if decision.get('evidenceId') is not None else ''
        check(custody == 'kept' or evidence, '移交、遗失或用尽必须选择本章证据编号')
        if custody == 'transferred' and re.search(r'展示|展开|摊开', evidence):
            check(re.search(r'递给|交给|交出|移交|接过|收走|扣押|收下|拿走|收进|交到', evidence), '展示、展开或摊开不等于物品已移交；请选择实际接收或交出事件，若仅查看则章末仍为kept')
        if custody == 'transferred' and re.search(r'存放|锁入|放入.{0,8}档案柜|归档|(?:收进|放进|放入|装入).{0,12}(?:工作夹|抽屉|背包|口袋|证物袋)', evidence):
            check(re.search(r'递给|交给|交出|移交|接过|收走|扣押|收下|拿走|交到|转交|交由', evidence), '存放、锁入档案柜或归档本身不证明已移交；请选实际交接证据，仍控制则为kept')
        if custody == 'kept':
            possessions.append(old_items[iid])
        changes.append({'item': old_items[iid], 'custody': custody, 'evidence': evidence})
    check(seen == set(old_items), '必须逐项判断全部前章持有物，未提及不等于遗失')
    for addition in rows(inventory.get('newPossessions'), 'newPossessions'):
        check(isinstance(addition, dict) and isinstance(addition.get('name'), str) and addition['name'].strip(), '新增物品名称无效')
        name, evidence = addition['name'], quote(addition.get('evidenceId'))
        if re.search(r'(?:键|按钮|开关|界面|屏幕|菜单|选项)$', name) and re.search(r'按|点击|点选|敲|操作|触碰|拨动', evidence):
            check(re.search(r'拿|取|接过|接收|收下|交给|递给|移交|保管|收存|锁入|放入|握|抓|携|带走|拎|揣|拆下|卸下|抠下', evidence), '仅操作接口或按键不能证明取得独立器物，须有实际拿取、拆卸或保管证据')
        if literal_names:
            check(name in p['prose'], '新增物品名称必须逐字出现在本章固定正文，不能改写或补出物品')
        check(name not in old_items.values() and name not in possessions, '已有物品不能换作新增物品重复持有，请用其itemId判断章末去向')
        possessions.append(name)
        changes.append({'item': name, 'custody': 'acquired', 'evidence': evidence})
    return {'characterId': cid, 'possessions': possessions, 'custodyChanges': changes}


def assemble(data, p):
    check(isinstance(data, dict), 'data必须为对象')
    check('threads' not in data, '增量提取不返回threads，只返回threadUpdates/newThreads，旧历史由程序原样保留')
    result = copy.deepcopy(data)
    discovery = None
    discovered_people = {}
    if 'discoveryOverride' in p:
        discovery = p['discoveryOverride']
        check(isinstance(discovery, dict) and set(discovery) == {'inventories', 'newThreads'}, '发现提取仅包含inventories/newThreads')
        check('newThreads' not in result, '分段提取时核心状态不得返回newThreads，新增线索仅由发现模型提供')
        result['newThreads'] = copy.deepcopy(rows(discovery['newThreads'], '发现模型newThreads'))
        for entry in rows(discovery['inventories'], '发现模型inventories'):
            check(isinstance(entry, dict) and set(entry) == {'characterId', 'inventoryDecisions', 'newPossessions'}, '发现模型人物仅包含characterId/inventoryDecisions/newPossessions')
            cid = entry.get('characterId')
            check(isinstance(cid, str) and cid in p.get('characterIds', []) and cid not in discovered_people, '发现模型人物ID未知、跨项目或重复：' + str(cid))
            discovered_people[cid] = copy.deepcopy(entry)
    if 'threadUpdatesOverride' in p:
        check('threadUpdates' not in result, '分段提取时核心状态不得返回threadUpdates，旧伏笔仅由专项模型提供')
        result['threadUpdates'] = rows(p['threadUpdatesOverride'], '专项模型threadUpdates')
    quote = evidence_reader(p)
    people = (result.get('snapshots') or {}).get('characters')
    selected_people = set()
    for person in rows(people, 'characters'):
        check(isinstance(person, dict) and 'possessions' not in person and 'custodyChanges' not in person, '增量人物状态不返回possessions/custodyChanges，使用inventoryDecisions和newPossessions')
        cid = person.get('characterId')
        if cid not in p.get('characterIds', []):
            matches = [c['assetId'] for c in p.get('characters', []) if c.get('name') == cid and c['assetId'] in p.get('characterIds', [])]
            check(len(matches) == 1, '人物引用不属于当前项目或姓名不唯一：' + str(cid))
            person['characterId'] = matches[0]
            p.setdefault('normalizations', []).append('已确认人物的唯一姓名转换为资产ID')
        selected_people.add(person['characterId'])
        if discovery is not None:
            check('inventoryDecisions' not in person and 'newPossessions' not in person, '分段提取时核心人物状态不得返回inventoryDecisions/newPossessions，物品仅由发现模型提供')
            check(person['characterId'] in discovered_people, '发现模型遗漏核心人物：' + person['characterId'])
            person.update({key: copy.deepcopy(discovered_people[person['characterId']][key]) for key in ('inventoryDecisions', 'newPossessions')})
        inventory = {'characterId': person['characterId'], 'inventoryDecisions': person.pop('inventoryDecisions', None), 'newPossessions': person.pop('newPossessions', None)}
        person.update(compile_inventory(inventory, {**p, 'characterId': person['characterId']}))
    if discovery is not None:
        check(selected_people == set(discovered_people), '发现模型必须且只能逐项覆盖核心人物，不能添加未选人物')

    previous = copy.deepcopy(p.get('previousThreads', []))
    threads = {t['id']: t for t in previous}
    originally_open = {t['id'] for t in previous if t['status'] != 'resolved'}
    seen = set()
    number = p['chapterNumber']
    for update in rows(result.pop('threadUpdates', None), 'threadUpdates'):
        check(isinstance(update, dict) and set(update) == {'id', 'resolutionDecision', 'evidenceIds', 'resolutionEvidenceId'}, '伏笔增量仅包含id/resolutionDecision/evidenceIds/resolutionEvidenceId，不允许重写描述或历史')
        tid = update.get('id')
        decision = update.get('resolutionDecision')
        check(decision in ('leave_open', 'resolve_from_evidence', 'keep_resolved'), 'resolutionDecision必须选择leave_open、resolve_from_evidence或keep_resolved')
        status = 'open' if decision == 'leave_open' else 'resolved'
        check(tid in threads and tid not in seen, '伏笔编号未知或重复：' + str(tid))
        seen.add(tid)
        check(status in ('open', 'resolved'), '伏笔状态无效')
        evidence = [quote(uid) for uid in rows(update.get('evidenceIds'), 'evidenceIds')]
        check(len(evidence) == len(set(evidence)), '本章同一伏笔的证据重复')
        thread = threads[tid]
        if thread['status'] == 'resolved':
            check(decision == 'keep_resolved', '已回收伏笔必须使用keep_resolved，不能重开或重新回收')
            check(update.get('resolutionEvidenceId') is None, '已回收伏笔不重新选择回收证据，resolutionEvidenceId应为null')
        elif status == 'resolved':
            check(decision == 'resolve_from_evidence', '未解伏笔不能用keep_resolved跳过本章回收取证')
            resolution = quote(update.get('resolutionEvidenceId'))
            check(evidence, '伏笔回收必须选择本章证据编号')
            thread.update(status='resolved', resolvedChapter=number, resolutionEvidence=resolution)
        else:
            check(update.get('resolutionEvidenceId') is None, '未回收伏笔的resolutionEvidenceId应为null')
        if evidence:
            thread.setdefault('developments', []).extend({'chapterNumber': number, 'evidence': e} for e in evidence)
    if number == (p.get('settings') or {}).get('totalChapters'):
        check(originally_open.issubset(seen), '末章必须逐项判断全部未解伏笔，未解也返回false，不得遗漏；已回收历史由程序保持，不要求重复返回或强制回收')
    for index, addition in enumerate(rows(result.pop('newThreads', None), 'newThreads')):
        check(isinstance(addition, dict) and isinstance(addition.get('description'), str) and addition['description'].strip(), '新伏笔描述无效')
        check(addition['description'] not in [t['description'] for t in previous], '新伏笔不能重复已有原始描述')
        status = addition.get('status')
        check(status in ('open', 'resolved'), '伏笔状态无效')
        evidence = [quote(uid) for uid in rows(addition.get('evidenceIds'), 'evidenceIds')]
        check(evidence, '新伏笔必须选择本章证据编号')
        suffix = index + 1
        tid = 'thread-' + str(number) + '-' + str(suffix)
        while tid in threads:
            suffix += 1
            tid = 'thread-' + str(number) + '-' + str(suffix)
        resolution = quote(addition.get('resolutionEvidenceId')) if status == 'resolved' else ''
        check(status == 'resolved' or addition.get('resolutionEvidenceId') is None, '未回收伏笔的resolutionEvidenceId应为null')
        thread = {'id': tid, 'description': addition['description'], 'status': status, 'plantedChapter': number,
                  'resolvedChapter': number if status == 'resolved' else None, 'resolutionEvidence': resolution,
                  'developments': [{'chapterNumber': number, 'evidence': e} for e in evidence]}
        previous.append(thread)
        threads[tid] = thread
    result['threads'] = previous
    return result
