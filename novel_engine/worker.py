"""Stateless JSON worker. No network, credentials, third party imports or file writes.

Schema adaptations: see docs/NOVEL_ENGINE.md for OpenClaw source provenance.
"""
import hashlib
import json
import re
import sys
from evidence import assemble, compile_inventory


def require(condition, message):
    if not condition:
        raise ValueError(message)


def text(value, name, required=False):
    require(isinstance(value, str), name + ' 必须为文本')
    require(len(value) <= 120000, name + ' 超出长度限制；未截断保存')
    if required:
        require(bool(value.strip()), name + ' 不能为空')
    return value


def obj(value, name):
    require(isinstance(value, dict), name + ' 必须为对象')
    return value


def array(value, name):
    require(isinstance(value, list) and len(value) <= 500, name + ' 必须为数组，最多500项')
    return value


def strings(value, name):
    return [text(v, name, True) for v in array(value, name)]


def decode_json(raw):
    raw = raw.strip().lstrip('\ufeff')
    if raw.startswith('```'):
        require(raw.endswith('```') and '\n' in raw, 'JSON代码块不完整')
        raw = raw[raw.index('\n') + 1:-3].strip()
    def unique(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, 'JSON字段重复：' + key)
            result[key] = value
        return result
    def invalid(value):
        raise ValueError('JSON不允许非有限数值：' + value)
    return json.loads(raw, object_pairs_hook=unique, parse_constant=invalid)


SCHEMAS = {
    'world': {'era': '时代', 'geography': '地理', 'tone': '基调', 'conflict': '核心冲突',
              'rules': [{'id': 'rule-1', 'rule': '规则', 'explanation': '作用与代价'}],
              'factions': [{'name': '势力', 'goal': '目标'}]},
    'character': {'name': '姓名', 'role': '定位', 'appearance': '外貌', 'voice': '语言风格',
                  'personality': '性格', 'values': '价值观', 'desires': '渴望', 'fears': '恐惧',
                  'blindSpot': '盲点', 'nonNegotiable': '底线', 'sacrifice': '愿意牺牲什么',
                  'startBelief': '初始信念', 'endBelief': '最终信念', 'secret': '秘密',
                  'backstory': '经历', 'arc': '成长弧线', 'relationships': [{'characterId': '已确认人物资产ID', 'description': '关系'}]},
    'outline': {'title': '书名', 'summary': '全书概述', 'arcs': [{'id': 'arc-1', 'title': '卷名',
                'units': [{'id': 'unit-1', 'title': '单元', 'chapters': [{'number': 1, 'title': '章名',
                'goal': '本章要面对的问题或冲突', 'characterIds': ['已确认人物资产ID'], 'plotPoints': ['可能的阻力、代价或推进方向，不是固定步骤'],
                'wordTarget': 1200}]}]}]},
    'chapter': {'chapterNumber': 1, 'title': '章名', 'content': '完整正文', 'summary': '基于正文的完整事件摘要，非正文截取',
                'scenes': ['场景'], 'plotBeats': ['节拍'],
                'snapshots': {'world': {'setting': '章末地点', 'time': '时间', 'facts': ['已发生事实']},
                              'chapter': {'majorEvents': ['本章事件'], 'openQuestions': ['未解问题']},
                              'characters': [{'characterId': '已确认人物资产ID', 'emotion': '章末情绪', 'goal': '当前目标', 'relationships': {}, 'knownFacts': ['本角色已知事实'], 'possessions': ['章末实际持有的证据或物品']}]},
                'threads': [{'id': 'thread-1', 'description': '首次埋设的线索描述，后文逐字保留', 'status': 'open', 'plantedChapter': 1, 'resolvedChapter': None, 'resolutionEvidence': '', 'developments': [{'chapterNumber': 1, 'evidence': '本章正文中的逐字短引文'}]}]}
}


def all_plans(data):
    result = []
    for arc in data.get('arcs', []):
        for unit in arc.get('units', []):
            result.extend(unit.get('chapters', []))
    return result


def compile_future_outline(data, scope, settings):
    """Attach native future directions to the unchanged accepted plan structure."""
    obj(data, '未写章节调整')
    require(set(data) == {'summary', 'chapters'}, '后续大纲只返回summary和未写chapters，不能重写已采用章计划或卷单元结构')
    text(data['summary'], 'summary', True)
    future = array(data['chapters'], 'chapters')
    first = scope['throughChapter'] + 1
    require([c.get('number') if isinstance(c, dict) else None for c in future] == list(range(first, settings['totalChapters'] + 1)), '后续大纲必须恰好包含全部未写章号，不得包含已采用章节、遗漏或重复')
    result = json.loads(json.dumps(scope['originalOutline']))
    require([c.get('number') for c in all_plans(result)] == list(range(1, settings['totalChapters'] + 1)), '原大纲章号与当前设置不符，不能局部调整后续方向')
    by_number = {c['number']: c for c in future}
    for arc in result['arcs']:
        for unit in arc['units']:
            unit['chapters'] = [by_number.get(c['number'], c) for c in unit['chapters']]
    result['summary'] = data['summary']
    return result


def compile_outline_tables(data, settings):
    """Group model-selected parent references; never infer missing grouping or text."""
    obj(data, '大纲平表')
    require(set(data) == {'title', 'summary', 'arcs', 'units', 'chapters'}, '大纲平表只包含title、summary、arcs、units、chapters')
    rows = {key: array(data[key], key) for key in ('arcs', 'units', 'chapters')}
    for key, records in rows.items():
        require(1 <= len(records) <= settings['totalChapters'], key + '数量与目标章数不符')
    arcs, units = {}, {}
    for row in rows['arcs']:
        require(set(obj(row, 'arc')) == {'id', 'title'}, '卷记录只包含id和title，不嵌套单元')
        identity = text(row['id'], 'arc.id', True)
        require(identity not in arcs, '卷ID重复')
        arcs[identity] = {'id': identity, 'title': text(row['title'], 'arc.title', True), 'units': []}
    for row in rows['units']:
        require(set(obj(row, 'unit')) == {'id', 'arcId', 'title'}, '单元记录只包含id、arcId和title，不嵌套章节或其他单元')
        identity = text(row['id'], 'unit.id', True)
        parent = text(row['arcId'], 'unit.arcId', True)
        require(identity not in units, '单元ID重复')
        require(parent in arcs, '单元引用了不存在的卷')
        unit = {'id': identity, 'title': text(row['title'], 'unit.title', True), 'chapters': []}
        units[identity] = unit
        arcs[parent]['units'].append(unit)
    require([row.get('number') if isinstance(row, dict) else None for row in rows['chapters']] == list(range(1, settings['totalChapters'] + 1)), '大纲平表章号必须完整连续且不重复')
    for row in rows['chapters']:
        require(set(obj(row, 'chapter')) == {'number', 'unitId', 'title', 'goal', 'characterIds', 'plotPoints'}, '章节平表字段不符')
        require(type(row['number']) is int, '章号必须为整数')
        parent = text(row['unitId'], 'chapter.unitId', True)
        require(parent in units, '章节引用了不存在的单元')
        units[parent]['chapters'].append({key: value for key, value in row.items() if key != 'unitId'})
    require(all(arc['units'] for arc in arcs.values()) and all(unit['chapters'] for unit in units.values()), '不能留下空卷或空单元')
    result = {'title': data['title'], 'summary': data['summary'], 'arcs': list(arcs.values())}
    require([row['number'] for row in all_plans(result)] == list(range(1, settings['totalChapters'] + 1)), '卷单元归属与章节顺序不一致；程序不重排章节或更改归属')
    return result


def author_brief_catalog(brief):
    def units(value):
        return len(value.encode('utf-16-le', errors='surrogatepass')) // 2

    catalog = []
    for part in re.finditer(r'[^。！？\r\n]*[。！？]|[^。！？\r\n]+', brief):
        quote = part.group()
        if re.search(r'[^ \t\f\v\u3000]', quote):
            start = units(brief[:part.start()])
            catalog.append({'id': 'brief-%d' % (len(catalog) + 1), 'start': start, 'end': start + units(quote), 'text': quote})
    return catalog


def author_brief_hash(brief):
    # Match Node's UTF-8 encoding even if a saved brief has a lone surrogate.
    return hashlib.sha256(re.sub(r'[\ud800-\udfff]', '\ufffd', brief).encode('utf-8')).hexdigest()


def author_action_binding(project, asset):
    authority = (asset.get('data') or {}).get('authorActionAuthority')
    brief = project.get('idea', '')
    if (not isinstance(authority, dict) or asset.get('stale') or authority.get('projectId') != project.get('id')
            or authority.get('sourceId') != 'brief' or authority.get('sourceHash') != author_brief_hash(brief)):
        return None
    spans = authority.get('spans')
    catalog = {row['id']: {key: value for key, value in row.items() if key != 'text'} for row in author_brief_catalog(brief)}
    if not isinstance(spans, list) or not all(isinstance(span, dict) and isinstance(span.get('id'), str) and catalog.get(span['id']) == span for span in spans):
        return None
    if len({span['id'] for span in spans}) != len(spans):
        return None
    return {'sourceId': 'brief', 'assetId': asset['id'], 'revision': asset.get('revision') or 1, 'spans': spans}


def compile_author_world(data, source):
    obj(data, '世界候选')
    require(set(data) == {'era', 'geography', 'tone', 'conflict', 'operationalConditions', 'authorActionRefs', 'factions'}, '作者主导的世界候选须分开返回运行条件和作者原句编号')
    project_id = text(source.get('projectId'), '作者来源项目', True)
    brief = text(source.get('text'), '作者原始要求')
    catalog = {row['id']: row for row in author_brief_catalog(brief)}
    ids = array(data['authorActionRefs'], '作者原句编号')
    require(all(isinstance(ref, str) and ref in catalog for ref in ids), '作者行动权限只能引用本项目简报的原句编号')
    require(len(set(ids)) == len(ids), '作者原句编号重复')
    conditions = array(data['operationalConditions'], '世界运行条件')
    rules = []
    for item in conditions:
        obj(item, '运行条件')
        require(set(item) == {'id', 'condition', 'consequence'}, '运行条件只能含编号、适用条件和流程后果')
        rules.append({'id': text(item['id'], '条件编号', True), 'rule': text(item['condition'], '适用条件', True), 'explanation': text(item['consequence'], '流程后果', True)})
    spans = [{key: value for key, value in catalog[ref].items() if key != 'text'} for ref in ids]
    compiled = {key: value for key, value in data.items() if key not in ('operationalConditions', 'authorActionRefs')}
    compiled['rules'] = rules
    compiled['authorActionAuthority'] = {'projectId': project_id, 'sourceId': 'brief', 'sourceHash': author_brief_hash(brief), 'spans': spans}
    return compiled


def prepare(p):
    step, state = p['step'], p['state']
    candidate_count = p.get('candidateCount', 1) if step == 'outline' else None
    if step == 'outline':
        require(type(candidate_count) is int and 1 <= candidate_count <= 3, '大纲候选数量需为1–3的整数')
    author_led = p.get('authorityMode') == 'author-led' and step != 'chapter'
    settings = state.get('novelSettings') or {'totalChapters': 3, 'wordsPerChapter': 1200}
    assets = state.get('assets', [])
    chapters = sorted([a for a in assets if a['type'] == 'chapter' and a.get('data', {}).get('chapterNumber')], key=lambda a: a['data']['chapterNumber'])
    number = p['chapterNumber']
    previous = [a for a in chapters if a['data']['chapterNumber'] < number]
    if author_led:
        context = {
            'authorIntent': {'brief': state['project'].get('idea', ''), 'request': p.get('note', '')},
            'sourceAuthority': {
                'authorIntent': '作者直接给出的要求。明确的条件、行为主体、允许项及禁止项沿用原文。',
                'world': '已采用的世界条件和规则用于补充背景。operationalConditions按适用场合影响设施或流程。conflict是创作方向。',
                'character': '人物身份、经历和个人取舍提供创作资料。角色的愿望或底线只归于本人。',
                'confirmedChapters': '已采用的正文是发生过的故事。人物的说法和猜测按原性质使用。',
                'outline': '已采用的大纲仍是未来方向。'
            },
            'project': {key: value for key, value in state['project'].items() if key != 'idea'},
            'settings': settings,
            'confirmedAssets': []
        }
        if step == 'world':
            context['authorActionCatalog'] = author_brief_catalog(context['authorIntent']['brief'])
        else:
            world = next((asset for asset in assets if asset['type'] == 'world'), None)
            binding = author_action_binding(state['project'], world) if world else None
            if binding:
                context['authorActionRefs'] = binding
    else:
        context = {'project': state['project'], 'settings': settings, 'confirmedAssets': [], 'creatorNote': p.get('note', '')}
    context['characterRegistry'] = [{'assetId': a['id'], 'name': a.get('data', {}).get('name') or a['fields'].get('name')} for a in assets if a['type'] == 'character']
    # Explicit whole-record budget: no 220-char truncation and no silent data loss.
    for a in assets:
        if a['type'] in ('world', 'character', 'outline'):
            if step == 'outline' and a['type'] == 'outline':
                # Acceptance preserves a plan's identity/version, not the truth
                # of its unwritten events. Keep old plans outside author canon.
                context.setdefault('proposedOutlines', []).append({'assetId': a['id'], 'revision': a.get('revision', 1), 'type': 'outline', 'stale': a.get('stale', False), 'scope': '旧计划参考；未来方向可调整，不是已发生事实或必须兑现的条件。不能以调整旧计划改写作者明确要求。', 'fields': a['fields'], 'data': a.get('data')})
                continue
            if step == 'chapter' and a['type'] == 'outline':
                # Future plans are not established facts. Only expose this chapter's
                # plan, while retaining the accepted outline's identity/version.
                plan = next((c for c in all_plans(a['data']) if c['number'] == number), None)
                context['confirmedAssets'].append({'assetId': a['id'], 'revision': a.get('revision', 1), 'type': 'outline', 'data': {'title': a['data']['title'], 'currentChapterPlan': plan}})
                continue
            asset = {'assetId': a['id'], 'revision': a.get('revision', 1), 'type': a['type'], 'stale': a.get('stale', False), 'fields': a['fields'], 'data': a.get('data')}
            if author_led and a.get('source') == 'ai' and isinstance(asset['data'], dict):
                # Generated display fields duplicate data. The old freeform
                # stance remains in the asset for editing, outside rule input.
                if not asset['stale']:
                    asset.pop('fields')
                if a['type'] == 'character':
                    omitted = {'nonNegotiable', 'secret'} if previous else {'nonNegotiable'}
                    asset['data'] = {key: value for key, value in asset['data'].items() if key not in omitted}
            if author_led and a['type'] == 'world' and isinstance(asset['data'], dict) and 'authorActionAuthority' in asset['data']:
                original = asset['data']
                asset['data'] = {key: value for key, value in original.items() if key not in ('authorActionAuthority', 'rules')}
                asset['data']['operationalConditions'] = [{'id': row.get('id'), 'condition': row['rule'], 'consequence': row['explanation']} for row in original.get('rules', [])]
                if 'fields' in asset:
                    asset['fields'] = {key: value for key, value in asset['fields'].items() if key != 'rules'}
            context['confirmedAssets'].append(asset)
    context['previousChapterSummaries'] = [{'number': a['data']['chapterNumber'], 'summary': a['data'].get('summary', '')} for a in previous]
    context['confirmedChapters'] = [{'assetId': a['id'], 'revision': a.get('revision', 1), 'number': a['data']['chapterNumber'], 'content': a['fields']['content'], 'summary': a['data'].get('summary', ''), 'snapshots': a['data'].get('snapshots'), 'threads': a['data'].get('threads', [])} for a in previous]
    if previous:
        context['previousChapter'] = previous[-1]['fields']
        context['snapshots'] = previous[-1]['data'].get('snapshots')
        context['threads'] = previous[-1]['data'].get('threads', [])
    target = next((a for a in assets if a['id'] == p.get('targetId')), None)
    if target:
        context['revisionTarget'] = {'assetId': target['id'], 'revision': target.get('revision', 1), 'reference': 'proposedOutlines'} if step == 'outline' and target['type'] == 'outline' else {'fields': target['fields'], 'data': target['data']}
    if step == 'outline':
        old_outline = target if target and target['type'] == 'outline' else None
        # A clean accepted prefix is historical material. Only unwritten nodes
        # may change; upstream edits and stale chapters retain the normal rebuild.
        if old_outline and not old_outline.get('stale') and 0 < len(previous) == len(chapters) == number - 1 and number <= settings['totalChapters'] and all(not a.get('stale') for a in previous):
            require([a['data']['chapterNumber'] for a in previous] == list(range(1, number)), '正式前文章号不连续，不能调整后续大纲')
            require([c.get('number') for c in all_plans(old_outline['data'])] == list(range(1, settings['totalChapters'] + 1)), '原大纲章号与当前设置不符，不能调整后续大纲')
            context['outlineContinuation'] = {'assetId': old_outline['id'], 'revision': old_outline.get('revision', 1), 'throughChapter': number - 1, 'acceptedChapters': [{'assetId': a['id'], 'revision': a.get('revision', 1), 'number': a['data']['chapterNumber']} for a in previous]}
            context.pop('revisionTarget', None)
    if step == 'chapter':
        outline = next(a for a in assets if a['type'] == 'outline' and a.get('data'))
        plan = next((c for c in all_plans(outline['data']) if c['number'] == number), None)
        require(plan is not None, '已到分章大纲末尾；请先扩展大纲。')
        context['chapterPlan'] = plan
        context['requiredCharacterIds'] = list(dict.fromkeys(
            [c['characterId'] for c in (context.get('snapshots') or {}).get('characters', [])]
            + plan.get('characterIds', [])))
    if step == 'outline' and p.get('contextProjection') == 'story-direction':
        # The application director supplies its bounded evidence projection.
        # This prepare call supplies author material and compiler identity only.
        context.pop('confirmedChapters', None)
        context.pop('previousChapter', None)
        context.pop('previousChapterSummaries', None)
        context.pop('snapshots', None)
        context.pop('threads', None)
    encoded = json.dumps(context, ensure_ascii=False)
    require(len(encoded) <= 100000, '故事上下文超过当前100000字符预算；请精简资料后重试，资料未被自动截断。')
    instruction = '基于当前灵感与已确认资料创作，禁止套用示例故事。只返回JSON对象 {"candidates":[{"label":"候选名","data":{...}}]}。data结构如下，示意文本需替换为真实内容：\n'
    outline_format = 'linked-tables-v1' if step == 'outline' and author_led and 'outlineContinuation' not in context else None
    schema = json.loads(json.dumps(SCHEMAS[step]))
    if author_led and step == 'world':
        schema.pop('rules')
        schema['operationalConditions'] = [{'id': '条件编号', 'condition': '适用场合及已有的设施、资源或程序条件', 'consequence': '对流程的直接后果'}]
        schema['authorActionRefs'] = []
    if step == 'outline':
        # Length is project configuration, not a creative model declaration.
        # Keep the established stored shape, but do not ask the model to echo it.
        for chapter in all_plans(schema):
            chapter.pop('wordTarget', None)
        if 'outlineContinuation' in context:
            example = dict(all_plans(schema)[0], number=number)
            schema = {'summary': '基于正式前文协调后的全篇概述，既定事实优先，未来取舍仍开放', 'chapters': [example]}
        elif outline_format:
            chapter = dict(all_plans(schema)[0], unitId='unit-1')
            schema = {'title': schema['title'], 'summary': schema['summary'],
                      'arcs': [{'id': 'arc-1', 'title': '卷名'}],
                      'units': [{'id': 'unit-1', 'arcId': 'arc-1', 'title': '单元'}], 'chapters': [chapter]}
    if step == 'chapter':
        schema['chapterNumber'] = number
        if context['characterRegistry']:
            example_ids = context['requiredCharacterIds'] or [context['characterRegistry'][0]['assetId']]
            example = schema['snapshots']['characters'][0]
            schema['snapshots']['characters'] = [dict(json.loads(json.dumps(example)), characterId=cid) for cid in example_ids]
        schema['threads'][0]['plantedChapter'] = number
        schema['threads'][0]['developments'][0]['chapterNumber'] = number
        if previous:
            schema['threads'] = json.loads(json.dumps(context['threads']))
            for thread in schema['threads']:
                thread.setdefault('developments', [])
                thread.setdefault('resolutionEvidence', '')
        else:
            schema['threads'][0]['id'] = 'new-thread-%d-1' % number
    if outline_format:
        instruction = '基于当前灵感与已确认资料创作，禁止套用示例故事。返回JSON候选对象，结构示例如下，示意文本需替换为真实内容：\n'
        instruction += json.dumps({'candidates': [{'label': '候选名', 'data': schema}]}, ensure_ascii=False)
    else:
        instruction += json.dumps(schema, ensure_ascii=False)
    instruction += '\n按sourceAuthority使用资料。作者已明确的规则保留行为主体和适用条件，补充背景、人物动机和剧情方向时沿用该规则。' if author_led else '\n创作者灵感与已确认资料是设定约束。'
    instruction += '核对时间线、技术启用年份、死亡时间和记忆代价，禁止用新机制取消既定代价。异常证据不等于已证明的阴谋；角色推断需与可观察事实区分。补充设定须与已确认资料相容，不能为了结局临时增加规则。所有人物引用用characterRegistry中的assetId，不要使用姓名、自身关系或编造ID。字段值中的英文双引号和换行必须正确JSON转义，输出完整闭合对象。'
    if step == 'world':
        if author_led:
            instruction += '\noperationalConditions只给出场所、资源或机构流程的适用条件与后果。作者对人物行动主体、许可或禁止的明确要求从authorActionCatalog选择原句编号，放进authorActionRefs。尚待发生的答应、决定、变更和结果留给正文。conflict描述当下冲突与诉求。'
        else:
            instruction += '\n字段职责：era/geography/rules只描述故事开始时已成立的背景与规则；conflict描述当下矛盾和双方诉求，不预写人物未来的选择、解决办法或结局。未来推进由分章大纲承载。'
    if author_led and step == 'character':
        instruction += '\nnonNegotiable写人物本人愿意承担代价来守住的底线。作者已经明确的公共规则和行动权限留在原资料里。'
    if step == 'outline':
        if 'outlineContinuation' in context:
            instruction += '\n本次只调整第%d至%d章尚未写作的方向，chapters按这些章号连续完整返回；程序保留书名、卷单元结构和已采用章计划。confirmedChapters是已发生的完整正文，优先于旧大纲；既定日程或资源条件已改变的冲突不可继续当作尚未改变。summary据此前文协调全篇，未来章节的goal说明需要带来的局面或关系变化，具体人物选择与实现过程仍由正文发展。人物引用只能用已确认assetId。' % (number, settings['totalChapters'])
        else:
            instruction += '\n全书必须恰好包含%d章，章号从1连续编号；每章目标%d字。人物引用只能用已确认的assetId。' % (settings['totalChapters'], settings['wordsPerChapter'])
        if outline_format:
            instruction += '\n卷、单元、章节分别放在arcs、units、chapters三个同级列表。unit.arcId与chapter.unitId明确你选择的归属；各列表按阅读顺序排列，章节在所属单元中连续。程序只组装这些明确引用，不替你分卷、分单元或补写内容。'
        instruction += '\n大纲职责：summary概述全书冲突、关键阻力与可能代价；goal描述本章需要面对的问题，不提前宣布已经实现的答案。plotPoints提供少量可调整的阻力、代价、尝试机会及其需要建立的条件，不是必须依次执行的事件清单。关键解法依赖的信息、资源或关系应在前面章节留出接触和铺垫的机会；尚未确定的条件写成需要查证或争取的可能，不提前当成已成立的背景。具体对白、人物答复、承诺条款与成功失败结果交给正文，不成套写死。最后一章回应已建立的矛盾和选择代价，不靠临时新增一个便利背景消除阻力，允许人物换方向或放弃方案。作者明确指定的事实、结局和边界仍保留，不以开放性改写作者要求。'
    if step == 'chapter':
        instruction += '\ncontent须写约%d字完整正文，以实际正文长度计算，不要把摘要或快照计入；scenes与plotBeats均为JSON字符串数组（即使只有一个场景也使用数组）。' % settings['wordsPerChapter']
        instruction += '\n只写第%d章的一个候选，沿用大纲目标字数。summary/三快照/threads必须依据本次正文，threads返回累积完整表，保留已有ID，回收才标resolved。禁止将计划中未发生的事件写入快照。' % number
        instruction += '\n人物快照的characterId及relationships的键只能使用已确认人物的assetId，不能使用姓名或新建ID。未建档配角可在正文出现，但不要为其生成快照或关系键；没有其他已确认人物时relationships返回空对象。'
        instruction += '\n人物快照必须逐项覆盖requiredCharacterIds（前章已跟踪人物与本章计划登场人物的并集），每个ID恰好一次。未首次登场且无前章状态的人物可以不出现。离场人物没有本章新事件时，由模型依据前章快照明确保持其状态、知情、关系与物品，不能因镜头未出现就丢弃人物、假定遗失或补写幕后行动。'
        instruction += '\n修订时用创作者修改后的正文作为依据。不得引入后文资料。'
        instruction += '\n衔接优先级：已确认世界规则与人物身份不可偷换；confirmedChapters是已经发生的正文与状态，优先于大纲计划。人物档案中的secret/endBelief属于作者资料，不代表角色此刻已经知道或已经成长到终点。承接前章地点、时间、知情范围、目标与证据持有状态；改变必须由本章事件支持，不得重演已经发生的发现或把已知事实重新当首次发现。'
        instruction += '\n新增发展条目的精确结构为 {"chapterNumber":%d,"evidence":"本章正文逐字引文"}；chapterNumber必须为整数，不能用chapter或number键。如果旧伏笔没有developments则视为空数组，不要回填前章历史；本章未发展该伏笔就返回原数组（可为空）。' % number
        instruction += '\n伏笔必须累计保留全部旧ID、原始description和plantedChapter。发展写进developments，不得改写旧描述换线索；保留旧发展，新发展用本章章号和正文逐字引文。仅重提或推进不等于回收。新伏笔只能埋在本章；旧open转resolved只能在本章，resolutionEvidence必须逐字出现在本章正文。已回收的状态、回收章和证据不可改写或重新开放。角色knownFacts与possessions只记录其实际知晓和持有的内容，不得把推测写成已证实事实。summary/majorEvents/world.facts也必须保留正文的认识限定：正文只有怀疑、如果、或许的因果或责任归属，摘要只能写角色怀疑，不能写事故已被重新定义或系统缺陷已被证实。物证与记忆只能支持其实际证明的范围，不跳步宣布幕后共谋。'
    elif candidate_count is not None:
        instruction += '\n本次候选数量为%d，candidates必须恰好返回%d个完整候选。候选数量由本次生成设置控制，与每份大纲的章数分别计算。' % (candidate_count, candidate_count)
    else:
        instruction += '\n返回两个候选；人物步骤返回人物候选，每个候选一次采纳一位，允许后续补充。'
    metadata_schema = json.loads(json.dumps(schema))
    if step == 'chapter':
        metadata_schema.pop('content')
    context_heading = '按职责组织的创作资料：' if step == 'outline' or author_led else '已确认上下文：'
    request_tail = '' if author_led else '\n\n创作者要求：\n' + p.get('note', '')
    return {**({'outlineFormat': outline_format} if outline_format else {}), **({'candidateCount': candidate_count} if candidate_count is not None else {}), 'settings': settings, 'context': context, 'metadataSchema': metadata_schema, 'prompt': {'sys': '你是中文小说创作助手。用户确认前一切结果都是草稿。只返回严格JSON，不输出Markdown。',
            'user': instruction + '\n\n' + context_heading + '\n' + encoded + request_tail}}


def validate(step, data, p):
    obj(data, 'data')
    require(data.get('schemaVersion', 1) == 1, '不支持的小说资料版本')
    data['schemaVersion'] = 1
    fields = {}
    review = {'kind': 'structural', 'warnings': [], 'note': '结构检查通过，候选仍待创作者审阅。'}
    ids = p.get('characterIds', [])
    normalizations = p.setdefault('normalizations', [])
    def character_id(value):
        if value in ids:
            return value
        matches = [c['assetId'] for c in p.get('characters', []) if c.get('name') == value and c['assetId'] in ids]
        require(len(matches) == 1, '人物引用不属于当前项目或姓名不唯一：' + str(value) + '；允许的assetId：' + json.dumps(ids, ensure_ascii=False) + '。未建档配角或机构只能在正文/事件提及，不创建其人物快照，也不写入relationships键。')
        normalizations.append('已确认人物的唯一姓名转换为资产ID')
        return matches[0]
    if step == 'world':
        for key in ('era', 'geography', 'tone', 'conflict'):
            fields[key] = text(data.get(key), key, True)
        rules = array(data.get('rules'), 'rules')
        require(bool(rules), '至少需要一条世界规则')
        for rule in rules:
            obj(rule, 'rule')
            text(rule.get('rule'), 'rule', True)
            text(rule.get('explanation'), 'explanation', True)
        fields['rules'] = json.dumps(rules, ensure_ascii=False, indent=2)
        for faction in array(data.get('factions'), 'factions'):
            obj(faction, 'faction'); text(faction.get('name'), 'faction.name', True); text(faction.get('goal'), 'faction.goal', True)
        fields['culturalNotes'] = json.dumps(data['factions'], ensure_ascii=False, indent=2)
    elif step == 'character':
        for key in ('name', 'role', 'appearance', 'voice', 'personality', 'values', 'desires', 'fears', 'blindSpot', 'nonNegotiable', 'sacrifice', 'startBelief', 'endBelief', 'secret', 'backstory', 'arc'):
            text(data.get(key), key, True)
        for relationship in array(data.get('relationships'), 'relationships'):
            obj(relationship, 'relationship')
            relationship['characterId'] = character_id(relationship.get('characterId'))
            text(relationship.get('description'), 'description', True)
        fields = {k: data[k] for k in ('name', 'appearance', 'voice', 'personality', 'backstory', 'arc')}
        fields.update(basics=data['role'], motivation=data['desires'], weaknesses=data['fears'], secrets=data['secret'], relationships=json.dumps(data['relationships'], ensure_ascii=False, indent=2))
    elif step == 'outline':
        fields['title'] = text(data.get('title'), 'title', True)
        fields['summary'] = text(data.get('summary'), 'summary', True)
        for arc in array(data.get('arcs'), 'arcs'):
            obj(arc, 'arc'); text(arc.get('id'), 'arc.id', True); text(arc.get('title'), 'arc.title', True)
            for unit in array(arc.get('units'), 'units'):
                obj(unit, 'unit'); text(unit.get('id'), 'unit.id', True); text(unit.get('title'), 'unit.title', True)
                for chapter in array(unit.get('chapters'), 'chapters'):
                    obj(chapter, 'chapter'); text(chapter.get('title'), 'chapter.title', True); text(chapter.get('goal'), 'goal', True)
                    strings(chapter.get('plotPoints'), 'plotPoints')
                    chapter['characterIds'] = [character_id(cid) for cid in array(chapter.get('characterIds'), 'characterIds')]
                    require(len(chapter['characterIds']) == len(set(chapter['characterIds'])), '大纲人物引用重复')
                    if 'wordTarget' not in chapter:
                        chapter['wordTarget'] = p['settings']['wordsPerChapter']
                        normalizations.append('章节目标字数来自项目写作设置')
                    require(type(chapter.get('wordTarget')) is int and 400 <= chapter['wordTarget'] <= 6000, 'wordTarget需为400–6000')
                    require(chapter['wordTarget'] == p['settings']['wordsPerChapter'], '单章目标字数与设定不一致')
        plans = all_plans(data)
        require([c.get('number') for c in plans] == list(range(1, p['settings']['totalChapters'] + 1)), '大纲章数或章号与设定不一致')
        fields['chapters'] = json.dumps(data['arcs'], ensure_ascii=False, indent=2)
    elif step == 'chapter':
        require(type(data.get('chapterNumber')) is int and data['chapterNumber'] == p['chapterNumber'], '章节编号不匹配')
        for key in ('title', 'content', 'summary'):
            fields[key] = text(data.get(key), key, True)
        require(len(data['content'].strip()) >= 400, '正文不足400字符，不能作为完整章节候选')
        for key in ('scenes', 'plotBeats'):
            fields[key] = '\n'.join(strings(data.get(key), key))
        snapshots = obj(data.get('snapshots'), 'snapshots')
        world = obj(snapshots.get('world'), 'world')
        text(world.get('setting'), 'setting', True); text(world.get('time'), 'time', True); strings(world.get('facts'), 'facts')
        ch = obj(snapshots.get('chapter'), 'chapter snapshot')
        strings(ch.get('majorEvents'), 'majorEvents'); strings(ch.get('openQuestions'), 'openQuestions')
        people = array(snapshots.get('characters'), 'characters')
        require(bool(people), '人物状态至少包含一位已确认角色')
        required_ids = p.get('requiredCharacterIds', [])
        require(isinstance(required_ids, list), 'requiredCharacterIds必须为人物ID数组')
        required_ids = list(dict.fromkeys(required_ids + [c['characterId'] for c in (p.get('previousSnapshots') or {}).get('characters', [])]))
        require(all(cid in ids for cid in required_ids), '必需人物不属于当前项目，请整理前章状态与本章计划')
        seen_characters = set()
        for character in people:
            obj(character, 'character'); character['characterId'] = character_id(character.get('characterId'))
            require(character['characterId'] not in seen_characters, '人物状态重复')
            seen_characters.add(character['characterId'])
            text(character.get('emotion'), 'emotion', True); text(character.get('goal'), 'goal', True)
            relationships = {}
            for cid, description in obj(character.get('relationships'), 'relationships').items():
                resolved = character_id(cid)
                require(resolved != character['characterId'], '人物关系不能引用自身')
                require(resolved not in relationships, '人物关系引用重复')
                relationships[resolved] = text(description, 'relationship', True)
            character['relationships'] = relationships
            for key in ('knownFacts', 'possessions'):
                if key in character:
                    strings(character[key], key)
            for item in character.get('possessions', []):
                require(not re.search(r'已移交|已交出|已归还|已被扣押|不再持有', item) or re.search(r'回执|收据|凭证', item), '当前持有物不能包含自称已移交、交出或归还的物品：' + item + '。不要用括号或虚构副本保留它；移交事件记入facts，只有正文明确留存的物品才列为possessions。')
        missing_characters = [cid for cid in required_ids if cid not in seen_characters]
        require(not missing_characters, '人物快照遗漏前章已跟踪或本章计划登场的人物：' + ','.join(missing_characters) + '。离场且无新事件者也须由模型明确保留前章状态和物品，不能静默删除。')
        thread_ids = set()
        for thread in array(data.get('threads'), 'threads'):
            obj(thread, 'thread'); tid = text(thread.get('id'), 'thread.id', True)
            require(tid not in thread_ids, '伏笔ID重复'); thread_ids.add(tid)
            text(thread.get('description'), 'description', True)
            require(thread.get('status') in ('open', 'resolved'), '伏笔状态需为open/resolved')
            planted, resolved = thread.get('plantedChapter'), thread.get('resolvedChapter')
            require(type(planted) is int and 1 <= planted <= p['chapterNumber'], '伏笔埋设章节无效')
            require((thread['status'] == 'open' and resolved is None) or (thread['status'] == 'resolved' and type(resolved) is int and planted <= resolved <= p['chapterNumber']), '伏笔回收章节无效')
        by_id = {t['id']: t for t in data['threads']}
        old_by_id = {t['id']: t for t in p.get('previousThreads', [])}
        for tid, current in by_id.items():
            old = old_by_id.get(tid)
            if old is None:
                require(current['plantedChapter'] == p['chapterNumber'], '新增伏笔只能埋设在本章：' + tid)
            if old and 'description' in old:
                require(current['description'] == old['description'], '伏笔原始描述不能改写或换意：' + tid + '；应保留：' + old['description'])
            transitioned = current['status'] == 'resolved' and (not old or old['status'] == 'open')
            if transitioned:
                require(current['resolvedChapter'] == p['chapterNumber'], '伏笔不能倒填前章回收：' + tid)
                evidence = text(current.get('resolutionEvidence'), 'resolutionEvidence', True)
                require(evidence in data['content'], '伏笔回收证据必须逐字出现在本章正文：' + tid)
            developments = array(current.get('developments', []), 'developments')
            old_developments = old.get('developments', []) if old else []
            require(developments[:len(old_developments)] == old_developments, '已有伏笔发展记录不能改写或丢失：' + tid)
            for event in developments[len(old_developments):]:
                obj(event, 'development')
                require(type(event.get('chapterNumber')) is int and event['chapterNumber'] == p['chapterNumber'], '新增伏笔发展只能记录本章：' + tid + '；每项必须使用整数键值 chapterNumber=' + str(p['chapterNumber']) + '，不能使用chapter/number或补写旧章；收到：' + json.dumps(event, ensure_ascii=False))
                require(text(event.get('evidence'), 'development.evidence', True) in data['content'], '伏笔发展证据必须逐字出现在本章正文：' + tid)
        for old in p.get('previousThreads', []):
            require(old['id'] in by_id, '前文伏笔遗漏：' + old['id'])
            current = by_id[old['id']]
            require(current['plantedChapter'] == old['plantedChapter'], '伏笔埋设章不能变更')
            if old['status'] == 'resolved':
                require(current['status'] == 'resolved' and current['resolvedChapter'] == old['resolvedChapter'], '已回收伏笔不能重新开放')
                if 'resolutionEvidence' in old:
                    require(current.get('resolutionEvidence') == old['resolutionEvidence'], '已回收伏笔证据不能改写')
        fields['wordCount'] = str(len(''.join(data['content'].split())))
        if int(fields['wordCount']) < p['settings']['wordsPerChapter']:
            review['warnings'].append('正文未达完整目标字数；新生成会拒绝保存，已有稿可继续审阅。')
    return {'data': data, 'fields': fields, 'review': review}


def parse(p):
    items = decode_json(p['raw'])
    normalizations = p.setdefault('normalizations', [])
    # Some compatible models wrap the requested array. Unwrap only this exact
    # envelope, then apply the same count, field and reference validation.
    if isinstance(items, dict) and set(items) == {'candidates'}:
        items = items['candidates']
    elif isinstance(items, dict) and set(items) == {'label', 'data'}:
        items = [items]
        normalizations.append('单候选对象转换为候选数组')
    elif isinstance(items, dict) and p['step'] == 'world' and 'authorActionSource' in p and set(items) == {'era', 'geography', 'tone', 'conflict', 'operationalConditions', 'authorActionRefs', 'factions'}:
        items = [{'label': items.get('tone') or '候选', 'data': items}]
        normalizations.append('完整世界对象自动补充候选包装')
    elif isinstance(items, dict) and ((set(SCHEMAS[p['step']]) - ({'content'} if 'prose' in p else set()) - ({'threads'} if 'evidenceUnits' in p else set())) | (((set() if 'discoveryOverride' in p else {'newThreads'}) if 'threadUpdatesOverride' in p else ({'threadUpdates'} if 'discoveryOverride' in p else {'threadUpdates', 'newThreads'})) if 'evidenceUnits' in p else set())).issubset(items):
        items = [{'label': items.get('title') or items.get('name') or items.get('tone') or '候选', 'data': items}]
        normalizations.append('完整资料对象自动补充候选包装')
    require(isinstance(items, list) and 1 <= len(items) <= 3, '需返回1–3个候选的JSON数组，或精确对象 {"candidates":[{"label":"候选名","data":{完整字段}}]}；data必需字段：' + ','.join(k for k in SCHEMAS[p['step']] if (k != 'content' or 'prose' not in p) and (k != 'threads' or 'evidenceUnits' not in p)) + ((',newThreads' if 'threadUpdatesOverride' in p else ',threadUpdates,newThreads') if 'evidenceUnits' in p else '') + '；收到顶层：' + (','.join(items.keys()) if isinstance(items, dict) else type(items).__name__))
    if 'candidateCount' in p:
        count = p['candidateCount']
        require(type(count) is int and 1 <= count <= 3, '候选数量需为1–3的整数')
        require(len(items) == count, '本次必须恰好返回%d个完整候选，实际返回%d个' % (count, len(items)))
    if 'prose' in p:
        require(p['step'] == 'chapter' and len(items) == 1, '正文状态提取只能返回一个章节候选')
        text(p['prose'], 'prose', True)
        require(len(''.join(p['prose'].split())) >= p['settings']['wordsPerChapter'], '正文未达完整目标，不能绑定状态')
    candidates = []
    for item in items:
        obj(item, 'candidate')
        if p['step'] == 'world' and 'authorActionSource' in p:
            item['data'] = compile_author_world(item.get('data'), obj(p['authorActionSource'], '作者行动来源'))
        if 'prose' in p:
            data = obj(item.get('data'), 'data')
            require('content' not in data, '状态提取不得返回或修改content；正文由服务原样绑定')
            if 'evidenceUnits' in p:
                data = assemble(data, p)
                item['data'] = data
            data['content'] = p['prose']
        scope = p.get('outlineContinuation') if p['step'] == 'outline' else None
        if p.get('outlineFormat'):
            require(p['step'] == 'outline' and p['outlineFormat'] == 'linked-tables-v1' and not scope, '大纲生成协议与操作范围不符')
            item['data'] = compile_outline_tables(item.get('data'), p['settings'])
        if scope:
            item['data'] = compile_future_outline(item.get('data'), scope, p['settings'])
        candidate = validate(p['step'], item.get('data'), p)
        if scope:
            candidate['outlineContinuation'] = {key: value for key, value in scope.items() if key != 'originalOutline'}
        candidate['label'] = text(item.get('label'), 'label', True)
        candidates.append(candidate)
    return {'candidates': candidates, 'normalizations': list(dict.fromkeys(normalizations))}


if __name__ == '__main__':
    try:
        payload = json.load(sys.stdin)
        result = compile_inventory(payload.get('inventory'), payload, literal_names=True) if payload['action'] == 'inventory' else decode_json(payload['raw']) if payload['action'] == 'decode' else prepare(payload) if payload['action'] == 'prepare' else parse(payload)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as error:
        print(json.dumps({'error': str(error)}, ensure_ascii=False))
        sys.exit(1)
