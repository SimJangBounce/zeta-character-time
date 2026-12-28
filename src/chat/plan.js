// [채팅창] 계획과 진행 단계. 화면을 전혀 모르는 순수한 계산만 둔다.
//
// 지금은 준비된 예시 계획을 쓴다.
// 나중에 외부 AI를 붙일 때는 makePlan만 바꾸면 된다.
const Plan = (() => {
  // label: 버튼에 보일 글 / line: 제타에 보낼 지문 ({이름}은 캐릭터 이름으로 바뀐다)
  const DEMO_STEPS = [
    { label: "운전해서 집에 도착하기", line: "{이름} 혼자 차를 몰아 집으로 돌아간다." },
    { label: "씻고 침대에 눕기", line: "집에 도착한 {이름} 씻고 나와 침대에 눕는다." },
    { label: "잠들기 전, 휴대폰을 들기", line: "잠들기 전, {이름} 휴대폰을 들어 연락을 한다." },
  ];

  // 받침이 있으면 "은", 없으면 "는"을 붙인다. (유진 → 유진은, 유나 → 유나는)
  function addParticle(name) {
    const code = name.charCodeAt(name.length - 1) - 0xac00; // 0xac00 = '가'
    const isHangul = code >= 0 && code < 11172;
    return name + (isHangul && code % 28 !== 0 ? "은" : "는");
  }

  function makePlan(characterName) {
    const subject = addParticle(characterName || "그");
    return {
      index: 0, // 지금 몇 번째 단계인지 (0부터)
      steps: DEMO_STEPS.map((step) => ({
        label: step.label,
        line: step.line.replace("{이름}", subject),
      })),
    };
  }

  const currentStep = (plan) => plan.steps[plan.index] || null;
  const isLastStep = (plan) => plan.index === plan.steps.length - 1;
  const completeStep = (plan) => ({ ...plan, index: plan.index + 1 });
  const skipToLast = (plan) => ({ ...plan, index: plan.steps.length - 1 });

  return { makePlan, currentStep, isLastStep, completeStep, skipToLast };
})();
