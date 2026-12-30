// AI에 쓴 금액을 계산하고 기록한다. 단위는 모두 달러다.
// Claude는 남은 금액을 알려 주지 않아서, 유저가 적은 잔액에서 쓴 만큼을 빼 짐작한다.

// Claude Haiku 5.5의 요금. 토큰(글자 조각) 100만 개당 달러다. 모델을 바꾸면 함께 고친다.
const PRICE = { input: 0.1, output: 0.5 };
const LONG_PRICE = { input: 0.5, output: 2.5 }; // 보낸 글이 10만 토큰을 넘을 때
const LONG_PROMPT = 100000;

const getToday = () => new Date().toLocaleDateString("ko");

function getCost({ input_tokens, output_tokens }) {
  const price = input_tokens > LONG_PROMPT ? LONG_PRICE : PRICE;
  return (input_tokens * price.input + output_tokens * price.output) / 1000000;
}

// total: 지금까지 쓴 금액 / today: day 날짜에 쓴 금액 / click, clickCost: 마지막으로 누른 버튼과 그 금액
// balance: 유저가 적은 잔액 / balanceAt: 잔액을 적었을 때의 total
async function load() {
  const { cost } = await chrome.storage.local.get("cost");
  const saved = { total: 0, day: getToday(), today: 0, click: 0, clickCost: 0, balance: null, balanceAt: 0, ...cost };
  return saved.day === getToday() ? saved : { ...saved, day: getToday(), today: 0 };
}

// AI에게 동시에 두 번 물으므로 기록도 동시에 일어난다. 한 줄로 세워야 서로 덮어쓰지 않는다.
let last = Promise.resolve();

// click: 어느 버튼 때문에 물었는지 구분하는 번호. 버튼과 상관없이 물었으면 0이다.
export function addCost(usage, click) {
  last = last
    .then(async () => {
      const cost = getCost(usage);
      const saved = await load();
      saved.total += cost;
      saved.today += cost;
      if (click > saved.click) Object.assign(saved, { click, clickCost: cost });
      else if (click && click === saved.click) saved.clickCost += cost;
      await chrome.storage.local.set({ cost: saved });
    })
    .catch(() => {}); // 기록에 실패해도 이야기는 이어져야 한다
}

// 잔액을 적거나(숫자) 지운다(null).
export async function setBalance(balance) {
  const saved = await load();
  await chrome.storage.local.set({ cost: { ...saved, balance, balanceAt: saved.total } });
}

// 설정 화면에 보여 줄 값. 아직 모르는 값은 null이다.
export async function readCost() {
  const { total, today, click, clickCost, balance, balanceAt } = await load();
  return {
    click: click ? clickCost : null,
    today,
    total,
    left: balance === null ? null : balance - (total - balanceAt),
  };
}
