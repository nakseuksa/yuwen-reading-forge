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
4. **大伞 ID 范围（`step3UmbrellaIds`）**：严格从 `data/dictionaries/emotions_8umbrellas.json` 的 `U1`–`U8` 中选取。
5. **防照抄 `rubricPoints` 铁律**：`criterionHint` 只描述采分维度要求（如“点明动作描写外壳”、“分析某词相比普通词的力度”），绝不直接照抄 `modelAnswer` 原句，以便孩子在第二阶段独立完成“二次升格重写”。
