import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import {
  makeApp, agentFor, dateFromNow, tomorrow, m, reservationBody,
} from './helpers.js';

// 가짜 parseNl. 테스트마다 impl을 바꿔 끼운다. 실제 Claude 호출은 절대 일어나지 않는다.
let impl;
let app;
let alice;

/** parseNl 원본 형식의 정상 응답: 내일 14:00, 3시간, 전기차. */
function okParse(overrides = {}) {
  return {
    date: tomorrow(),
    start: '14:00',
    end: null,
    durationHours: 3,
    type: '전기차',
    zone: null,
    ...overrides,
  };
}

beforeEach(async () => {
  impl = async () => okParse();
  ({ app } = makeApp({ parseNl: (text, ctx) => impl(text, ctx) }));
  alice = await agentFor(app, 'ALICE01', '앨리스');
  impl = async () => okParse();
});

function parse(text = '내일 오후 2시부터 3시간 전기차') {
  return alice.post('/api/nl').send({ text });
}

describe('말로 예약 사용 가능 여부', () => {
  it('ANTHROPIC_API_KEY도 parseNl도 없으면 nlEnabled=false, POST /api/nl은 404 nl_disabled', async () => {
    const plain = makeApp();
    const bob = await agentFor(plain.app, 'BOB01', '밥');

    const config = await request(plain.app).get('/api/config');
    expect(config.status).toBe(200);
    expect(config.body.nlEnabled).toBe(false);

    const res = await bob.post('/api/nl').send({ text: '내일 2시 전기차' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('nl_disabled');
  });

  it('parseNl을 주입하면 nlEnabled=true', async () => {
    const res = await request(app).get('/api/config');
    expect(res.status).toBe(200);
    expect(res.body.nlEnabled).toBe(true);
  });
});

describe('말로 예약 정상 동작', () => {
  it('원본 객체가 서버에서 정규화된 criteria로 바뀐다', async () => {
    const res = await parse();
    expect(res.status).toBe(200);
    expect(res.body.criteria).toMatchObject({
      date: tomorrow(),
      start: m(14),
      end: m(17),
      type: '전기차',
      zone: null,
    });
  });

  it('추천은 전부 전기차·빈 자리, 거리 오름차순, 최대 3개', async () => {
    const slots = (await alice.get('/api/slots')).body;
    const evCount = slots.filter((s) => s.type === '전기차').length;

    const res = await parse();
    expect(res.status).toBe(200);
    const recs = res.body.recommendations;
    expect(recs).toHaveLength(Math.min(3, evCount));
    expect(recs.length).toBeLessThanOrEqual(3);
    for (const r of recs) expect(r.type).toBe('전기차');
    for (let i = 1; i < recs.length; i++) {
      expect(recs[i - 1].distance).toBeLessThanOrEqual(recs[i].distance);
    }
  });

  it('같은 시간대에 추천 자리를 예약하면 그 자리는 추천에서 빠진다', async () => {
    const first = (await parse()).body.recommendations[0];
    expect(first).toBeDefined();

    const booked = await alice
      .post('/api/reservations')
      .send(reservationBody({ date: tomorrow(), slot: first.id, start: m(14), end: m(17) }));
    expect(booked.status).toBe(201);

    const after = await parse();
    expect(after.status).toBe(200);
    expect(after.body.recommendations.map((r) => r.id)).not.toContain(first.id);
  });

  it('type이 null이면 일반 자리만 추천한다', async () => {
    impl = async () => okParse({ type: null });

    const res = await parse('내일 2시 3시간');
    expect(res.status).toBe(200);
    expect(res.body.criteria.type).toBe('일반');
    expect(res.body.recommendations.length).toBeGreaterThan(0);
    for (const r of res.body.recommendations) expect(r.type).toBe('일반');
  });
});

describe('말로 예약 오류', () => {
  it('7일 밖 날짜는 400 out_of_range', async () => {
    impl = async () => okParse({ date: dateFromNow(8) });
    const res = await parse();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('out_of_range');
  });

  it.each([
    ['문자열 응답', async () => 'just a string'],
    ['배열 응답', async () => ['array']],
    ['null 응답', async () => null],
    ['date가 숫자', async () => okParse({ date: 20261222 })],
    ['start가 숫자', async () => okParse({ start: 14 })],
    ['durationHours가 문자열', async () => okParse({ durationHours: '3' })],
  ])('쓰레기 응답(%s)은 400 nl_parse_failed', async (_label, fake) => {
    impl = fake;
    const res = await parse();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('nl_parse_failed');
  });

  it('parseNl이 throw하면 502 nl_upstream', async () => {
    impl = async () => {
      throw new Error('upstream down');
    };
    const res = await parse();
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('nl_upstream');
  });

  it('미로그인이면 401', async () => {
    const res = await request(app).post('/api/nl').send({ text: '내일 2시 전기차' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('unauthorized');
  });

  it('text가 비었으면 400', async () => {
    const res = await parse('');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid_input');
  });

  it('text가 201자이면 400, 200자는 허용', async () => {
    const tooLong = await parse('가'.repeat(201));
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toBe('invalid_input');

    const ok = await parse('가'.repeat(200));
    expect(ok.status).toBe(200);
  });
});

describe('API 키 비노출', () => {
  it('서버 응답 어디에도 API 키 문자열이 없다', async () => {
    const KEY = 'sk-test-secret';
    const bodies = [];

    const keyed = makeApp({
      env: { ANTHROPIC_API_KEY: KEY },
      parseNl: async (text) => {
        if (text === '실패') throw new Error(`upstream failed with key ${KEY}`);
        return okParse();
      },
    });
    const bob = await agentFor(keyed.app, 'BOB01', '밥');

    bodies.push((await request(keyed.app).get('/api/config')).body);
    bodies.push((await bob.post('/api/nl').send({ text: '내일 2시 전기차' })).body);
    bodies.push((await bob.post('/api/nl').send({ text: '실패' })).body);
    bodies.push((await bob.post('/api/nl').send({ text: '' })).body);

    for (const body of bodies) {
      expect(JSON.stringify(body)).not.toContain(KEY);
    }
  });
});

describe('말로 예약 보호 장치', () => {
  it('Claude가 거절하면(code: refused) 400 nl_parse_failed', async () => {
    impl = async () => { throw Object.assign(new Error('refused'), { code: 'refused' }); };
    const res = await parse();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('nl_parse_failed');
  });

  it('한 사람이 1분에 10번을 넘기면 429 rate_limited', async () => {
    for (let i = 0; i < 10; i++) expect((await parse()).status).toBe(200);
    const res = await parse();
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('rate_limited');
  });
});
