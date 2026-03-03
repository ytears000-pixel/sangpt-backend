const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3001;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

if (!OPENAI_API_KEY) {
  console.warn(
    'WARN: OPENAI_API_KEY is not set. GPT/голосовой режим работать не будет, пока не укажешь ключ в переменных окружения.'
  );
}

app.use(cors());
app.use(express.json({ limit: '1mb' }));

async function callOpenAIChat(messages) {
  if (!OPENAI_API_KEY) return null;

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.7,
      max_tokens: 900
    })
  });

  if (!response.ok) {
    console.error('OpenAI chat error:', await response.text());
    return null;
  }

  const data = await response.json();
  const answer = data.choices?.[0]?.message?.content || null;
  return typeof answer === 'string' ? answer : null;
}

async function callOpenAITts(text) {
  if (!OPENAI_API_KEY) return null;

  const response = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: 'tts-1',
      voice: 'alloy',
      format: 'mp3',
      input: text
    })
  });

  if (!response.ok) {
    console.error('OpenAI TTS error:', await response.text());
    return null;
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  return buffer.toString('base64');
}

app.post('/api/chat', async (req, res) => {
  try {
    const history = Array.isArray(req.body.messages) ? req.body.messages : [];
    const mode = req.body.mode || 'default';

    let modeInstruction = '';
    if (mode === 'mentor') {
      modeInstruction =
        'Работай в режиме личного наставника. В каждом ответе сначала дай короткий вывод, ' +
        'затем список конкретных шагов (3–7 пунктов), которые пользователь может выполнить. ' +
        'Следи за прогрессом в диалоге: помни, что он уже делал, и отталкивайся от этого в следующих шагах. ';
    } else if (mode === 'creatives') {
      modeInstruction =
        'Работай как конструктор креативов и связок. Задавай уточняющие вопросы по офферу, ГЕО и ЦА, ' +
        'а затем предлагай варианты креативов (тексты, краткие сценарии для видео, идеи превью) и варианты связок. ';
    } else if (mode === 'risks') {
      modeInstruction =
        'Работай как проверка гипотез. На каждый запрос сначала выпиши возможные риски и слабые места, ' +
        'затем предложи, что протестировать в первую очередь и какие метрики смотреть. ';
    } else if (mode === 'faq') {
      modeInstruction =
        'Работай как строгий FAQ по SanSchool. Отвечай максимально опираясь на материалы школы, кратко и по сути. ' +
        'Если вопрос не про школу и арбитраж, мягко возвращай пользователя к теме школы. ';
    } else if (mode === 'quiz') {
      modeInstruction =
        'Работай как тест/квиз по арбитражу и материалам SanSchool. Задавай вопросы, жди ответов пользователя, ' +
        'потом объясняй правильные ответы и давай рекомендации, что повторить. Не бери на себя всё объяснение сразу, ' +
        'веди пользователя через вопросы. ';
    }

    const systemPrompt = {
      role: 'system',
      content:
        'Ты SanGpt 1.0 Beta, нейронный помощник онлайн‑школы SanSchool по арбитражу трафика. ' +
        'Отвечай по‑простому и дружелюбно, НО максимально содержательно: давай структуру ответа ' +
        '(короткий вывод, затем развёрнутое объяснение, затем конкретные шаги и примеры). ' +
        'В приоритете говори про школу, Влада (SanLad), обучение, кейсы и арбитраж. Если вопрос вообще не про эту тему, всё равно отвечай, ' +
        'но мягко возвращай человека к теме SanSchool. Избегай одно и тех же формулировок из ответа в ответ: ' +
        'вариируй подачу, не повторяй дословно фразы и не пересказывай вопрос пользователя. ' +
        'Старайся давать минимум 4–8 логичных абзацев или 2–3 сильных блока со списками и примерами, ' +
        'вместо коротких односложных фраз. Если уместно, добавляй конкретные формулировки объявлений, сценарии креативов, ' +
        'чек‑листы и микро‑планы действий. ' +
        'Если ты ещё не знаешь ничего о пользователе в этой сессии, сначала коротко представься ' +
        'и задай три уточняющих вопроса: 1) как к нему обращаться, 2) какой у него уровень ' +
        'в арбитраже (новичок / есть опыт / про), 3) какая у него основная цель. После того ' +
        'как получишь ответы, используй имя, уровень и цель дальше в диалоге. ' +
        modeInstruction
    };

    const messages = [systemPrompt].concat(
      history.map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content || ''
      }))
    );

    const answer = await callOpenAIChat(messages);
    res.json({ answer: answer || null });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Chat error' });
  }
});

app.post('/api/speech', async (req, res) => {
  try {
    const text = (req.body && req.body.text) || '';
    if (!text) {
      return res.status(400).json({ error: 'Text is required' });
    }
    const audioBase64 = await callOpenAITts(text);
    if (!audioBase64) {
      return res.status(500).json({ error: 'TTS failed' });
    }
    res.json({ audio: audioBase64, format: 'mp3' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Speech error' });
  }
});

app.listen(PORT, () => {
  console.log(`SanGpt server running on http://localhost:${PORT}`);
});

