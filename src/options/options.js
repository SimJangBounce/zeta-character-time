// 설정 화면. API 키, 동의, 켜기/끄기를 저장하고 요금, 최근 판단, 점검 결과를 보여 준다.
import { readCost } from "../cost.js";

const WON = 1500; // 1달러를 원화로 어림할 때 쓰는 값
const find = (id) => document.getElementById(id);

async function load() {
  const saved = await chrome.storage.local.get({ apiKey: "", agreed: false, enabled: true, "chat:useNarrator": true });
  find("apiKey").value = saved.apiKey;
  find("agreed").checked = saved.agreed;
  find("enabled").checked = saved.enabled;
  find("narrator").checked = saved["chat:useNarrator"];
}

find("save").addEventListener("click", async () => {
  const apiKey = find("apiKey").value.trim();
  const agreed = find("agreed").checked;
  const enabled = find("enabled").checked;
  await chrome.storage.local.set({ apiKey, agreed, enabled });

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
}

// 열려 있는 탭마다 물어본다. 제타 대화방에서 도는 main.js만 답한다.
find("check").addEventListener("click", async () => {
  const tabs = await chrome.tabs.query({});
  const answers = await Promise.all(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, { type: "getReport" }).catch(() => null)));
  find("report").textContent = answers.filter(Boolean).join("\n\n") || "열려 있는 제타 대화방을 찾지 못했어요. 대화방을 열거나 새로고침(F5)한 뒤 다시 눌러 주세요.";
});

find("narrator").addEventListener("change", (event) => chrome.storage.local.set({ "chat:useNarrator": event.target.checked }));

chrome.storage.onChanged.addListener(() => {
  showLog();
  showCost();
});

find("remove").addEventListener("click", async () => {
  await chrome.storage.local.remove("apiKey");
  find("apiKey").value = "";
  find("status").textContent = "키를 지웠어요.";
});

load();
showLog();
showCost();
