// 설정 화면. API 키, 동의, 켜기/끄기를 저장하고 요금과 최근 판단을 보여 준다.
import { readCost, setBalance } from "../cost.js";

const WON = 1500; // 1달러를 원화로 어림할 때 쓰는 값
const find = (id) => document.getElementById(id);

async function load() {
  const saved = await chrome.storage.local.get({ apiKey: "", agreed: false, enabled: true });
  find("apiKey").value = saved.apiKey;
  find("agreed").checked = saved.agreed;
  find("enabled").checked = saved.enabled;
}

find("save").addEventListener("click", async () => {
  const apiKey = find("apiKey").value.trim();
  const agreed = find("agreed").checked;
  const enabled = find("enabled").checked;
  const before = await chrome.storage.local.get({ apiKey: "" });
  await chrome.storage.local.set({ apiKey, agreed, enabled });
  if (before.apiKey && before.apiKey !== apiKey) await setBalance(null); // 다른 키의 잔액은 쓸 수 없다

  if (!apiKey || !agreed || !enabled) {
    find("status").textContent = "저장했어요. 지금은 예시 계획을 씁니다.";
    return;
  }
  find("status").textContent = "저장했어요. 키를 확인하는 중…";
  find("status").textContent = await checkKey(apiKey);
});

// 모델 목록을 물어봐서 키가 맞는지 확인한다. 글을 만들지 않으므로 크레딧 잔액은 알 수 없다.
async function checkKey(apiKey) {
  try {
    const response = await fetch("https://api.anthropic.com/v1/models", {
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2026-10-21",
        "anthropic-dangerous-direct-browser-access": "true",
      },
    });
    if (response.ok) return "키가 맞아요. AI가 계획을 세웁니다.";
    if (response.status === 401) return "저장했지만 키가 맞지 않아요. 다시 복사해 주세요.";
    return `저장했지만 키를 확인하지 못했어요 (${response.status})`;
  } catch {
    return "저장했지만 Claude에 연결하지 못했어요.";
  }
}

async function showLog() {
  const { "chat:log": log = [] } = await chrome.storage.local.get("chat:log");
  const items = log.map(({ time, text }) => {
    const item = document.createElement("li");
    item.textContent = `${new Date(time).toLocaleTimeString("ko")} ${text}`;
    return item;
  });
  find("log").replaceChildren(...(items.length > 0 ? items : ["아직 없어요"]));
}

async function showCost() {
  const cost = await readCost();
  const toText = (dollar) => `약 ${Math.round(dollar * WON).toLocaleString("ko")}원 ($${dollar.toFixed(4)})`;
  find("costClick").textContent = cost.click === null ? "아직 없어요" : toText(cost.click);
  find("costToday").textContent = toText(cost.today);
  find("costTotal").textContent = toText(cost.total);
  find("costLeft").textContent = cost.left === null ? "아래에 지금 잔액을 적어 주세요" : toText(Math.max(0, cost.left));
}

find("saveBalance").addEventListener("click", async () => {
  const balance = find("balance").valueAsNumber;
  if (!(balance >= 0)) {
    find("balanceStatus").textContent = "0 이상의 숫자를 적어 주세요.";
    return;
  }
  await setBalance(balance);
  find("balance").value = "";
  find("balanceStatus").textContent = "저장했어요. 이제부터 쓴 만큼 빼서 보여 줄게요.";
});

chrome.storage.onChanged.addListener(() => {
  showLog();
  showCost();
});

find("remove").addEventListener("click", async () => {
  await chrome.storage.local.remove("apiKey");
  await setBalance(null);
  find("apiKey").value = "";
  find("status").textContent = "키를 지웠어요.";
});

load();
showLog();
showCost();
