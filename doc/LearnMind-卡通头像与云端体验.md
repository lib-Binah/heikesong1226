# LearnMind 教师团队与云端课堂体验

本次由助手模拟学生操作，使用自编示例教材和独立的测试档案。结果来自实际浏览器操作与服务返回，不代表真实学生反馈。

[桌面教师团队](LearnMind-教师团队-卡通桌面.png) · [手机教师团队](LearnMind-教师团队-卡通手机.png) · [随堂练习批改](LearnMind-云端教材批改.png) · [规划师的复习建议](LearnMind-云端教材复习建议.png)

## 从学生的角度看

| 学生的操作 | 实际体验和改动 |
| --- | --- |
| 教师团队逐一打开六位老师 | 保留原角色顺序和发型、眼镜、服装配色，改为二维卡通。老师卡片、对话框、今日建议与教材练习共用同一图集。进入教师团队不再额外生成今日练习。 |
| 选择「MemoraX 云端」 | 原来即使服务端已配置，仍只显示一个空白密钥框。现在清楚标明服务端是否已配置，开始后通过提交和回读确认连接。原有本地档案不自动上传。 |
| 导入样例，打开「1.2 导数与切线」 | 原来要等云端写入完成才显示正文。调整后先显示本地内容，后台按顺序记录进度，等待时展示同步提示。重复打开当天同一阅读位置会复用已核验记录。 |
| 选择「切线斜率」并答错 | DeepSeek 实际生成了给定导数为负数的判断题。测试选择了「切线竖直，斜率不存在」。批改页标出正确选项、对应原文和推测的错因，安排次日复习。 |
| 向学习规划师提问「教材该复习什么？」 | 根据已核验的教材记录，显示最近练习、独立答题统计、待复习的知识点、错因与复习日期。可以从对话返回教材。进度类回答由服务端直接整理，教材记录无需再发到模型。 |
| 刷新网页并回到今日学习 | 小节、切线斜率和次日复习安排保留。教材练习单独统计，不会改变日常学科练习的加权分数。 |

## 验证范围

- 真实云端第一次尝试时，检索正常，写入返回 HTTP 422。工作记录改用 `mode=default` 与 `add_only=true`，异步写入后核实任务成功，并通过 `output_mode=raw` 取回原始消息。比对应用、学生、会话和内容摘要后才启用新记录。参数参考 [MemoraX 接口文档](https://www.memoraxai.com/docs/api/zh/)。
- 改动前一次小节切换耗时约 5.5 秒。改动后一次切换从点击到显示正文约 73 毫秒，连续两页的云端同步约 14 秒后确认。两次操作的网络和排队情况不同，耗时仅作体验记录。仍需等云端确认才能使用最新记录。
- 真实浏览器测试使用隔离的 Edge 窗口和合成记录，检查了新增、回读、教材作答、规划师建议和页面刷新。跨日调度、篡改检测、档案切换和撤销场景另由本地自动测试覆盖。没有改动真实学生档案。测试数据单独写入 MemoraX，云端原件的清理由账户管理者在控制台核验。
- 建议后续优先改善两点。第一，教材交卷时先在本机给出批改结果，云端确认后再更新长期复习记录。第二，在「学习记忆」增加按教材浏览的视图，支持学生核对和纠正错因。当前在「本书学习记录」查看教材进度。

## 头像制作

使用内置图像生成工具，根据[原始图集](../frontend/public/teachers.webp)进行风格转换。保留[原尺寸 PNG](LearnMind-教师卡通头像.png)，页面加载[压缩后的 WebP](../frontend/public/teachers-cartoon.webp)。上排依次为数学老师、英语老师、出题老师，下排依次为批改老师、学习规划师、记忆管理师。

<details>
<summary>查看最终生成提示词</summary>

```text
Use case: style-transfer. Create the finished single 3:2 landscape sprite sheet for LearnMind's teacher avatars. The attached picture is the edit target for identities and cell placement. Fully redraw the same six friendly adult teachers as very cute and clearly two-dimensional hand-inked Japanese and Chinese educational comic mascots, with big expressive round dark eyes with two bright glints, small friendly open smiles, simple highlighted locks of hair, subtle rosy cheeks with tiny strokes, confident thick dark espresso outlines, clean flat colour and one layer of cel shadows. Whimsical and warm chibi cartoon portraits, never photoreal, never 3D, no skin texture, no plastic.
Exact geometry: the FULL rectangular image is a continuous three-column by two-row grid of six equal edge-to-edge SQUARE cells without dividers, margins or borders. Preserve the center of each head at its cell center so that each can later be clipped to a circle. Identical bust framing and similar head size for all. Show their entire hairstyles with a little margin above the hair and on both sides and their shoulders at bottom. Keep ears inside crop and make facial features simple and distinct at 46px. Every cell is a solid flat pastel background, not a circle. Top left math teacher, short wavy black hair and bold round black glasses, blue sweater over white collar on sky blue. Top middle English teacher, brown high side ponytail, wispy bangs, lavender collared blouse on lilac. Top right exercise teacher, fluffy tousled chestnut short hair, cream hoodie on apricot. Bottom left grading teacher, straight black bob, fine round gold glasses and coral blouse on blush pink. Bottom middle planning teacher, shoulder-length wavy auburn hair and green knit top on mint. Bottom right memory teacher, older gentleman with silver swept hair, short salt-and-pepper beard and moustache, round glasses, dark navy turtleneck on periwinkle. Keep each teacher recognizable, give each a subtly individual expression. No other elements, no text, no watermarks, no symbols, no objects, no words, no border lines.
```

</details>
