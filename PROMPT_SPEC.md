# Antigravity 协同产题包规范（`PassagePack` 生成指南）

平时当孩子有新的校内阅读错题卷或想拓展新篇目时，您既可以在网页内点击 **「题库书架 → 导入新篇」**，也可以直接在 Antigravity 对话中发送原文（或试卷照片），附上一句：

> “请按项目根目录 `PROMPT_SPEC.md` 规范，将这篇阅读拆解为标准题包写入 `data/passages/` 目录。”

## 题包字段约束

1. **保存路径**：`data/passages/<英文短ID>.json`（UTF-8 编码）。
2. **`genreLight` 取值**：
   - `"green-prose"`：现代文文学类（写人记事、散文、小说）
   - `"green-poetry"`：古诗词鉴赏
   - `"yellow-classical"`：文言文阅读（请在 `parentGuide.classicalGlossary` 中附重点实虚词直译清单）
   - `"red-nonliterary"`：说明文 / 议论文 / 非连续性文本（触发红灯理性边界提醒）
3. **母题 ID 范围（`step2ArchetypeIds`）**：严格从 `data/dictionaries/archetypes_9plus6.json` 的 `A1`–`A9`（现代文）与 `B1`–`B6`（古诗词）中选取 1–2 项。
4. **情感格局与大伞范围（`step4Pattern` / `step3UmbrellaIds` / `step4SubEmotions`）**：
   - `step4Pattern` 从 `"single-focus"`（单核深掘）、`"arc-shift"`（历时演变链）、`"coexist-tension"`（共时交织体）、`"dual-layer"`（双层·表里反差）中选 1 项；宁精勿凑，单核文不硬凑 2–3 个近义词。
   - `step3UmbrellaIds` 严格从 `data/dictionaries/emotions_8umbrellas.json` 的 `U1`–`U8` 中选取，且须覆盖 `step4SubEmotions` 出现的全部 `umbrellaId`。
   - `step4SubEmotions` 每项建议填写 `word`、`perspective`、`holderRole`、`stageLabel`、`target`（指向对象特质）、`umbrellaId`、`category`（`emotion` / `attitude` / `mood`）、`evidenceParaIndex`、`evidenceQuote`。
5. **第 5 步抠词规范（`step5KeyWords`）**：
   - 每篇提炼 2–4 个覆盖真题考点的前景化词/虚词/细节，附 `matchTokens`（原文可匹配子串数组）。
   - `lens` 严格取 5 维机制之一：`"kinetic-precision"`（精准炼字）、`"figurative-transfer"`（跨界修辞）、`"contrast-irony"`（轻重反差）、`"function-rhythm"`（虚词节奏标点）、`"detail-voice"`（人物声口细节）；`analysis` 直接写剖析，不要重复加机制前缀。
6. **防照抄 `rubricPoints` 铁律**：`criterionHint` 只描述采分维度要求（如“点明动作描写外壳”、“分析某词在语境中的力度/反差”），绝不直接照抄 `modelAnswer` 原句，以便孩子在第二阶段独立完成“二次升格重写”。
