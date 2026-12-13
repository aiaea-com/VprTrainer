"""Plan0039 deterministic authoring of twelve-task variants, never workbook import.

Preserves approved passage bytes and the separate demo/refs/samples. This is source
authoring, not a runtime dependency or a deployment helper. --check is read-only.
"""
import argparse
import csv
import hashlib
import io
import json
import re
import sys
from pathlib import Path
sys.dont_write_bytecode = True
from uat_authoring import REVIEW, CONTRADICTIONS

ROOT = Path(__file__).resolve().parents[1]
# Editorial answers below refer only to the approved authored passages.
SPECS = [
    dict(id='rainbow', main='Радуга появляется из-за прохождения солнечного света через капли воды.',
         outline=['Как появляется радуга', 'Цвета радуги', 'Когда можно увидеть радугу'],
         question='При каком расположении солнца и дождя можно увидеть радугу?',
         term='призма', meaning='Прозрачное тело, которое преломляет свет.',
         synonym=('красивое', 'прекрасное'), antonym=('слабее', 'сильнее'),
         morpheme=('Солнечный', 5), noun=(12, {'солнце': ('neuter', 'second', 'singular', 'nominative'),
         'человека': ('masculine', 'second', 'singular', 'genitive'), 'дождь': ('masculine', 'second', 'singular', 'nominative')}),
         adjective=(6, {}, [('Белый', 'свет'), ('солнечный', 'свет'), ('разных', 'цветов')], 'солнечный', ('masculine', 'singular', 'nominative')),
         verbs=(7, ['проходит', 'разделяются'])),
    dict(id='fog', main='Туман возникает из капелек воды при охлаждении воздуха и исчезает при потеплении.',
         outline=['Из чего состоит туман', 'Где и когда возникает туман', 'Исчезновение тумана и осторожность'],
         question='Почему после потепления туман постепенно исчезает?',
         term='видимость', meaning='Возможность различать окружающие предметы.',
         synonym=('далёкие', 'отдалённые'), antonym=('быстро', 'медленно'),
         morpheme=('маленькие', 3), noun=(6, {'туман': ('masculine', 'second', 'singular', 'nominative'),
         'рек': ('feminine', 'first', 'plural', 'genitive'), 'озёр': ('neuter', 'second', 'plural', 'genitive'),
         'болот': ('neuter', 'second', 'plural', 'genitive')}),
          adjective=(3, {}, [('водяной', 'пар'), ('маленькие', 'капли')], 'водяной', ('masculine', 'singular', 'nominative')),
         verbs=(3, ['образуется', 'охлаждается', 'превращается'])),
    dict(id='snow', main='Текст объясняет образование снежинок и значение снежного покрова для природы.',
         outline=['Как образуется снег', 'Форма снежинок и свойства снега', 'Как снег изменяет и защищает природу'],
         question='Как снежный покров помогает растениям и животным зимой?',
         term='кристалл', meaning='Твёрдое тело с упорядоченным строением и определённой формой.',
         synonym=('сложную', 'непростую'), antonym=('тяжёлой', 'лёгкой'),
         morpheme=('Снежный', 14), noun=(12, {'покрывало': ('neuter', 'second', 'singular', 'nominative'),
         'траву': ('feminine', 'first', 'singular', 'accusative'), 'землю': ('feminine', 'first', 'singular', 'accusative'),
         'листья': ('masculine', 'second', 'plural', 'accusative')}),
         adjective=(14, {}, [('Снежный', 'покров'), ('сильного', 'охлаждения')], 'Снежный', ('masculine', 'singular', 'nominative')),
         verbs=(3, ['соединяются', 'образуют'])),
    dict(id='wind', main='Ветер — движение воздуха, вызванное разницей температуры и давления; он полезен, но может быть опасен.',
         outline=['Почему возникает ветер', 'Как движутся воздушные массы', 'Значение ветра и осторожность'],
         question='Для чего человек использует энергию ветра?',
         term='энергия', meaning='Способность совершать работу, например вырабатывать электричество.',
         synonym=('повреждает', 'портит'), antonym=('слабым', 'сильным'),
         morpheme=('воздушных', 8), noun=(15, {'Человек': ('masculine', 'second', 'singular', 'nominative'),
         'энергию': ('feminine', 'first', 'singular', 'accusative'), 'ветра': ('masculine', 'second', 'singular', 'genitive'),
         'получения': ('neuter', 'second', 'singular', 'genitive'), 'электричества': ('neuter', 'second', 'singular', 'genitive')}),
         adjective=(14, {}, [('Сильные', 'потоки'), ('воздушные', 'потоки')], 'воздушные', ('none', 'plural', 'nominative')),
          verbs=(10, ['бывает', 'ломает', 'повреждает'])),
    dict(id='ice', main='Выходить на лёд опасно; осторожное поведение и помощь взрослых защищают от несчастного случая.',
         outline=['Почему лёд может быть непрочным', 'Опасные места и поведение на льду', 'Как действовать при несчастном случае'],
         question='Почему нельзя бежать к берегу, если лёд треснул?',
         term='полынья', meaning='Открытое пространство воды среди льда.',
         synonym=('опасные', 'рискованные'), antonym=('тонким', 'толстым'),
         morpheme=('зимнем', 15), noun=(4, {'прочность': ('feminine', 'third', 'singular', 'nominative'),
         'температуры': ('feminine', 'first', 'singular', 'genitive'), 'толщины': ('feminine', 'first', 'singular', 'genitive'),
         'условий': ('neuter', 'second', 'plural', 'genitive')}),
         adjective=(15, {}, [('Правильное', 'поведение'), ('несчастного', 'случая'), ('зимнем', 'водоёме')], 'Правильное', ('neuter', 'singular', 'nominative')),
          verbs=(7, ['может', 'двигаться', 'давать', 'замерзнуть'])),
    dict(id='rain', main='Во время сильного дождя нужно соблюдать правила безопасности на улице и возле электрических проводов.',
         outline=['Опасности затопленной дороги', 'Где укрыться и как вести себя в машине', 'Осторожность возле проводов и после дождя'],
         question='Почему нельзя приближаться к проводу, лежащему на земле?',
         term='сцепление', meaning='Взаимодействие колёс с дорогой, препятствующее скольжению.',
         synonym=('неожиданно', 'внезапно'), antonym=('высокими', 'низкими'),
         morpheme=('скользкими', 14), noun=(2, {'количество': ('neuter', 'second', 'singular', 'nominative'),
         'воды': ('feminine', 'first', 'singular', 'genitive'), 'дорогах': ('feminine', 'first', 'plural', 'prepositional'),
         'тротуарах': ('masculine', 'second', 'plural', 'prepositional')}),
          adjective=(7, {}, [('рекламными', 'щитами'), ('строительными', 'конструкциями'), ('высокими', 'деревьями')], 'рекламными', ('none', 'plural', 'instrumental')),
         verbs=(1, ['может', 'начаться'])),
    dict(id='road', main='Пешеходу необходимо соблюдать правила и быть внимательным, чтобы безопасно пользоваться дорогами.',
         outline=['Как готовиться к переходу улицы', 'Осторожность возле машин и во время перехода', 'Заметность пешехода и ежедневное соблюдение правил'],
         question='Зачем пешеходу нужны световозвращающие элементы?',
         term='обзор', meaning='Возможность видеть пространство перед собой и вокруг.',
         synonym=('полезно', 'целесообразно'), antonym=('безопасно', 'опасно'),
         morpheme=('дорожного', 15), noun=(7, {'Машина': ('feminine', 'first', 'singular', 'nominative'),
         'обзор': ('masculine', 'second', 'singular', 'accusative'), 'водитель': ('masculine', 'second', 'singular', 'nominative'),
         'пешехода': ('masculine', 'second', 'singular', 'accusative')}),
          adjective=(11, {}, [('тёмное', 'время'), ('световозвращающие', 'элементы')], 'тёмное', ('neuter', 'singular', 'accusative')),
         verbs=(12, ['помогают', 'заметить'])),
    dict(id='gas', main='При запахе газа нужно избегать огня и электрических приборов, выйти в безопасное место и вызвать специалистов.',
         outline=['Что опасно при запахе газа', 'Выход из помещения и вызов аварийной службы', 'Ожидание специалистов и защита детей'],
         question='Откуда следует вызывать аварийную службу при запахе газа?',
         term='утечка', meaning='Непредусмотренный выход газа из оборудования или труб.',
         synonym=('необычный', 'непривычный'), antonym=('маленькие', 'большие'),
          morpheme=('газовое', 12), noun=(1, {'квартире': ('feminine', 'first', 'singular', 'prepositional'),
          'доме': ('masculine', 'second', 'singular', 'prepositional'), 'человек': ('masculine', 'second', 'singular', 'nominative'),
          'запах': ('masculine', 'second', 'singular', 'accusative'), 'газа': ('masculine', 'second', 'singular', 'genitive')}),
          adjective=(10, {}, [('аварийную', 'службу'), ('опасной', 'концентрации')], 'аварийную', ('feminine', 'singular', 'accusative')),
         verbs=(13, ['дождаться', 'выполнять'])),
]
GENDERS = dict(masculine='мужской', feminine='женский', neuter='средний', none='не определяется во множественном числе')
NUMBERS = dict(singular='единственное', plural='множественное')
CASES = dict(nominative='именительный', genitive='родительный', dative='дательный', accusative='винительный', instrumental='творительный', prepositional='предложный')


def selection(label, correct, distractors):
    # Neutral public keys and varied positions do not encode the private answer.
    offset = hashlib.sha256((label + correct).encode()).digest()[0] % (len(distractors) + 1)
    choices = [*distractors]
    choices.insert(offset, correct)
    options = {f'choice-{i + 1}': value for i, value in enumerate(choices)}
    return dict(type='selection', label=label, options=options, validation=dict(value=f'choice-{offset + 1}'))


def grammar(words, adjective=False):
    parts = [dict(key='word', type='string' if adjective else 'word', label='Выбранное слово', validation=list(words))]
    fields = [('number', 'Число', NUMBERS), ('gender', 'Род (если есть)', {**GENDERS, 'none': 'нет'})] if adjective else [('gender', 'Род', GENDERS)]
    if not adjective:
        fields.append(('declension', 'Склонение', dict(first='1-е', second='2-е', third='3-е')))
    if not adjective:
        fields.append(('number', 'Число', NUMBERS))
    fields.append(('case', 'Падеж', CASES))
    parts += [dict(key=key, type='selection', label=label, options=options) for key, label, options in fields]
    return dict(type='multipart', parts=parts, validation=[
        dict(when=dict(word=word), then=dict(zip([f[0] for f in fields], (values[1], values[0], values[2]) if adjective else values))) for word, values in words.items()])


def task(number, sections, context=None):
    checks = []
    for index, section in enumerate(sections):
        if isinstance(section, str) or section.get('type') == 'ru-word' and 'parts' in section:
            continue
        paths = [[index, part['key'], 'value'] for part in section['parts']] if section['type'] == 'multipart' else [
            [index, 'accent' if section['type'] == 'ru-word' else 'value']]
        for path in paths:
            explanation = {
                1: 'Ударение поставлено неверно.',
                2: 'Нужно выписать слово, в котором букв больше, чем звуков.',
                3: 'Выбранная мысль не передаёт основное содержание текста.',
                4: 'Этот пункт не подходит на выбранное место в плане текста.',
                5: 'Выбранный вопрос содержит утверждение, противоречащее тексту.',
                6: 'Выбранное объяснение не передаёт значение слова в тексте.',
                7: 'Выбранное слово передаёт другое значение, не подходящее к этому предложению.',
                8: 'Слово не соответствует схеме или записано не в форме из предложения.',
                9: 'В списке существительных есть лишние формы или пропущены нужные.',
                10: 'Нужно выписать все сочетания прилагательного с существительным в указанном порядке.',
                11: 'В списке глаголов есть лишние формы или пропущены нужные.',
                12: 'Выбранная ситуация не показывает, как учатся на ошибках.',
            }[number]
            if len(path) == 3:
                explanation = dict(word='Слово не входит в указанный набор для разбора.',
                    gender='Неверно указан род выбранного слова.', declension='Неверно указано склонение выбранного слова.',
                    number='Неверно указано число выбранного слова.', case='Неверно указан падеж выбранного слова.')[path[1]]
            checks.append(dict(path=path, maximum='1', awards=[dict(when='matched', credit='1')],
                               otherwise=explanation))
    result = dict(id=f'q{number}', number=number, sections=sections,
                  scoring=dict(maximum='1', thresholds=[dict(at='0.7', points='0.5'), dict(at='0.9', points='1')], checks=checks))
    if context:
        result['context'] = context
    return result


def tasks(spec):
    review = REVIEW[spec['id']]
    term = {'ice': 'след', 'gas': 'источник'}.get(spec['id'], review['meaning'][1])
    term_forms = f'«{term}» («{review["meaning"][1]}»)' if term != review['meaning'][1] else f'«{term}»'
    sentence, nouns = spec['noun']
    adj_sentence, _, pairs, selected, features = spec['adjective']
    word, source = spec['morpheme']
    diagram_words = {
        'rainbow': ['Солнечный', 'движения'], 'fog': ['водяной', 'маленькие'],
        'snow': ['Снежный', 'сильного'], 'wind': ['движение', 'воздушных'],
        'ice': ['Правильное', 'зимнем'], 'rain': ['скользкими'],
        'road': ['дорожного', 'движения'], 'gas': ['газовое'],
    }[spec['id']]
    adjective_features = {
        'rainbow': {'Белый': ('masculine', 'singular', 'nominative'), 'солнечный': ('masculine', 'singular', 'nominative'),
                    'разных': ('none', 'plural', 'genitive')},
        'fog': {'водяной': ('masculine', 'singular', 'nominative'), 'маленькие': ('none', 'plural', 'accusative')},
        'snow': {'Снежный': ('masculine', 'singular', 'nominative'), 'сильного': ('neuter', 'singular', 'genitive')},
        'wind': {'Сильные': ('none', 'plural', 'nominative'), 'воздушные': ('none', 'plural', 'nominative')},
        'ice': {'Правильное': ('neuter', 'singular', 'nominative'), 'несчастного': ('masculine', 'singular', 'genitive'),
                'зимнем': ('masculine', 'singular', 'prepositional')},
        'rain': {w: ('none', 'plural', 'instrumental') for w in ['рекламными', 'строительными', 'высокими']},
        'road': {'тёмное': ('neuter', 'singular', 'accusative'), 'световозвращающие': ('none', 'plural', 'accusative')},
        'gas': {'аварийную': ('feminine', 'singular', 'accusative'), 'опасной': ('feminine', 'singular', 'genitive')},
    }[spec['id']]
    return [
        task(1, ['Произнеси данные ниже слова, поставь в них знак ударения над ударными гласными.', *[
            dict(type='ru-word', text=w.replace('\u0301', ''), validation=dict(accent=w.index('\u0301') if '\u0301' in w else w.lower().index('ё') + 1))
            for w in review['accents']]]),
        task(2, ['В данном ниже предложении найди слово, в котором звуков меньше, чем букв. Выпиши это слово.',
                 'День был тёплым и ясным.',
                 dict(type='text-input', label='Слово', validation=dict(value=['День']))]),
        task(3, ['Что хотел сказать автор читателю? Определи основную мысль текста.',
                 selection('Основная мысль', spec['main'], review['main_wrong'])], 'reading'),
        task(4, ['Составь план текста из трёх пунктов. В ответе ты можешь использовать сочетания слов или предложения.', *[
            selection(f'Пункт {i + 1}', point, [p for p in review['outline'] if p != point])
            for i, point in enumerate(review['outline'])]], 'reading'),
        task(5, ['Выбери вопрос, который поможет определить, насколько точно твои одноклассники поняли его содержание.',
                 selection('Вопрос', spec['question'], review['questions_wrong'])], 'reading'),
        task(6, [f'Как ты понимаешь значение слова {term_forms} в данном предложении?',
                 source_sentence(spec['id'], review['meaning'][0]),
                 dict(selection('Значение слова', review['meaning'][2], [p[0] for p in review['meaning'][3]]),
                      prefix=f'{term.capitalize()} — это')]),
        task(7, [f'Замени слово «{review["synonym"][1]}» из {review["synonym"][0]}-го предложения близким по значению словом.',
                 dict(selection('Синоним', review['synonym'][2], [p[0] for p in review['synonym'][3]]),
                      prefix=f'{review["synonym"][1].capitalize()} —')], 'reading'),
        task(8, [f'В {source}-м предложении найди слово, состав которого соответствует схеме:',
             dict(type='ru-word', parts=[dict(type=t) for t in ['root', 'suffix', 'ending']]),
              'Выпиши это слово.', dict(type='text-input', label='Слово по схеме', validation=dict(value=diagram_words))], 'reading'),
        task(9, [f'Выпиши из {sentence}-го предложения все имена существительные в той форме, в которой они употреблены в предложении.',
             dict(type='string-collection', label='Существительные', validation=list(nouns)),
              'Укажи род, склонение, число, падеж одной из форм имени существительного (на выбор)', grammar(nouns)], 'reading'),
        task(10, [f'Выпиши из {adj_sentence}-го предложения все формы имён прилагательных с именами существительными, к которым они относятся.',
             dict(type='string-collection', label='Словосочетания', validation=[' '.join(pair) for pair in pairs]),
              'Укажи число, род (если есть), падеж одной из форм имени прилагательного (на выбор).', grammar(adjective_features, adjective=True)], 'reading'),
        task(11, [f'Выпиши из {spec["verbs"][0]}-го предложения все глаголы в той форме, в которой они употреблены в предложении.',
             dict(type='string-collection', label='Глаголы', validation=spec['verbs'][1])], 'reading'),
        task(12, ['Подумай и выбери, в какой жизненной ситуации уместно будет употребить выражение *На ошибках учатся.*',
              dict(selection('Ситуация', 'Ученик разобрал ошибку в диктанте и научился писать слово правильно.',
                             ['Друзья поздравили одноклассника с днём рождения.', 'Семья гуляла в парке в солнечный день.']),
                   prefix='Выражение На ошибках учатся будет уместно в ситуации, когда')]),
    ]


def read_table(name):
    return list(csv.DictReader(io.StringIO((ROOT / f'data/{name}.tsv').read_text()), delimiter='\t'))


def source_sentence(test_id, number):
    text = (ROOT / f'data/contexts/{test_id}.reading.BodyMarkdown.md').read_text()
    return re.search(rf'\({number}\)\s*(.*?)(?=\s*\(\d+\)|$)', text, re.S).group(1).strip()


def table_bytes(fields, rows):
    def field(value):
        return '' if value is None or value == '' else '"' + str(value).replace('"', '""') + '"'
    return ('\t'.join(fields) + '\n' + ''.join('\t'.join(field(row.get(key)) for key in fields) + '\n' for row in rows)).encode()


def outputs():
    original = read_table('questions')
    # Keep required non-null ShowContext last: nullable cells remain intact without
    # trailing separator whitespace. TSV+ binds named columns, not their order.
    fields = [key for key in original[0] if key != 'ShowContext'] + ['ShowContext']
    rows = [row for row in original if row['TestId'] == 'demo']
    result, provenance = {}, []
    for spec in SPECS:
        test_id = spec['id']
        authored = tasks(spec)
        for value in authored:
            number = value['number']
            rows.append(dict(TestId=test_id, Id=value['id'], Number=number, CategoryId='language', QuestionTypeId='sections',
                             PromptMarkdown=value['sections'][0], ShowContext=str('context' in value).lower(),
                             ContextId=value.get('context'), ConfigJson=None))
            result[ROOT / f'data/questions/{test_id}.q{number}.ConfigJson.json'] = (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()
        body = (ROOT / f'data/contexts/{test_id}.reading.BodyMarkdown.md').read_bytes()
        provenance.append(dict(testId=test_id, passageSha256=hashlib.sha256(body).hexdigest(), tasks=12,
                               authoring='Plan0039 editorial exercises; not workbook answers'))
    result[ROOT / 'data/questions.tsv'] = table_bytes(fields, rows)
    types = read_table('question-types')
    types = [row for row in types if row['Id'] != 'sections'] + [dict(Id='sections', Name='Задания с разделами', InteractionKind='sections',
        RequiredCapabilitiesJson=json.dumps(['large-screen', 'keyboard', 'mouse']))]
    result[ROOT / 'data/question-types.tsv'] = table_bytes(list(types[0]), types)
    # The shared local sentence belongs to q2, not to the approved reading passage.
    sources = read_table('text-sources')
    for row in sources:
        if row['TestId'] != 'demo' and row['OwnerKind'] == 'question':
            row['Text'] = 'День был тёплым и ясным.'
    result[ROOT / 'data/text-sources.tsv'] = table_bytes(list(sources[0]), sources)
    result[ROOT / 'tools/publication/section-provenance.json'] = (json.dumps(dict(
        format='vpr-section-content/1', passages=provenance, templates=12,
        sourceOnlyPreserved=['data/refs', 'data/samples'], officialWorkbook=False), ensure_ascii=False, indent=2) + '\n').encode()
    review = {}
    for spec in SPECS:
        data = REVIEW[spec['id']]
        review[spec['id']] = dict(
            comprehension=dict(
                mainDistractors=data['main_wrong'], falsePremiseQuestions=data['questions_wrong'],
                contradictions=[dict(option=option, sentence=n, text=source_sentence(spec['id'], n))
                                for options, numbers in zip([data['main_wrong'], data['questions_wrong']], CONTRADICTIONS[spec['id']])
                                for option, n in zip(options, numbers)],
                evidence=[dict(number=n, text=source_sentence(spec['id'], n))
                          for n in range(1, len(re.findall(r'\(\d+\)', (ROOT / f'data/contexts/{spec["id"]}.reading.BodyMarkdown.md').read_text())) + 1)],
                outline=data['outline'], outlineDistractorReason='Valid point at another ordered position, not an unrelated topic.'),
            vocabulary=dict(meaning=data['meaning'], synonym=data['synonym'],
                            meaningContext=data['meaning_context'], synonymContext=data['synonym_context']),
            grammar=dict(nounSentence=source_sentence(spec['id'], spec['noun'][0]), nouns=spec['noun'][1],
                         adjectiveSentence=source_sentence(spec['id'], spec['adjective'][0]), pairs=spec['adjective'][2],
                         verbSentence=source_sentence(spec['id'], spec['verbs'][0]), verbs=spec['verbs'][1]))
    result[ROOT / 'tools/publication/uat-editorial-review.json'] = (json.dumps(review, ensure_ascii=False, indent=2) + '\n').encode()
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--write', action='store_true')
    mode.add_argument('--check', action='store_true')
    args = parser.parse_args()
    for path, data in outputs().items():
        if args.write:
            path.write_bytes(data)
        else:
            assert path.read_bytes() == data, f'Stale authored content: {path.relative_to(ROOT)}'
    print('Eight approved passages preserved; 96 twelve-template tasks checked' if not args.write else 'Authored 96 section tasks; originals preserved')
