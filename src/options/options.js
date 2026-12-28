// 설정 화면. API 키, 동의, 켜기/끄기를 저장한다.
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
  await chrome.storage.local.set({ apiKey, agreed, enabled });

  const usesAi = apiKey && agreed && enabled;
  find("status").textContent = usesAi ? "저장했어요. AI가 계획을 세웁니다." : "저장했어요. 지금은 예시 계획을 씁니다.";
});

find("remove").addEventListener("click", async () => {
  await chrome.storage.local.remove("apiKey");
  find("apiKey").value = "";
  find("status").textContent = "키를 지웠어요.";
});

load();
