import { createRoot } from 'react-dom/client';
import { observer } from 'mobx-react-lite';
import { WordSelection } from '@vprtrainer/word-selection';
import { Panel } from '@vprtrainer/ui';
import { WordFixtureStore } from './state/WordFixtureStore.ts';
import './styles/main.css';

const store = new WordFixtureStore();
const App = observer(() => <main className="mx-auto max-w-5xl space-y-6 p-8">
  <header><h1 className="text-3xl font-bold">VPR Trainer</h1>
    <p>Синтетический пример для разработки. Это не полный тест ВПР.</p></header>
  <Panel title="Задание: выбор слов">
    <p>Перетащите слова из текста в рабочую область. Проверки правильности нет.</p>
    <label>Режим выбора <select aria-label="Режим выбора" value={store.mode}
      onChange={e => store.setMode(e.target.value as 'single' | 'multiple')}>
      <option value="multiple">Несколько слов</option><option value="single">Одно слово</option>
    </select></label>
    <button type="button" onClick={store.reset}>Начать заново</button>
    <WordSelection key={store.context.snapshotId} context={store.context}
      selected={store.selected} onChange={store.change} />
  </Panel>
  <p>Работа хранится только в памяти страницы. Обновление страницы удалит её.</p>
</main>);

createRoot(document.getElementById('root')!).render(<App />);
