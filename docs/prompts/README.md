# Dayphase 提示词

这一组提示词把「一段经历」翻译成 `scene.json`，是后续接心率、运动、情绪数据的入口。
目前只有提示词本身，仓库里还没有任何数据采集或调用逻辑。

## 两个阶段

```
原始记录  ──[ dayphase-lifelog-theme ]──▶  一段 2–4 句的氛围描写
                                              │
                                              ▼
                        ──[ dayphase-grid-hero ]──▶  scene.json
```

| 文件 | 作用 | 输入 | 输出 |
|---|---|---|---|
| `dayphase-lifelog-theme.md` | 把一天的时间戳、零散笔记、数字和空白，压缩成「这天是什么材质、什么温度」的描写。刻意剥掉人名、地名、片名和原始数字，也不做任何诊断。 | 一天的记录 | 2–4 句英文散文，或 `NO_THEME` |
| `dayphase-grid-hero-v0.21.0.md` | 把任意文本（含上一阶段的产物）转成一份合法的 `scene.json`。**这是当前版本**，优先用这份。 | 任意文本 | 纯 JSON |
| `dayphase-grid-hero-v0.20.0.md` | 上一版，保留作对照。与 v0.21.0 的主要差别：允许 `ascii` / `binary` 退化为纯粹的肌理和排线，并补充了配对图层（色块 + 同款字形）的用法。 | 同上 | 同上 |

## 为什么分成两步

一步到位的提示词会让模型一边理解文本、一边操心参数，结果是两头都做不好：
要么画出字面插图，要么吐出一份能通过校验但没有主张的 JSON。
拆开之后，第一阶段只需要回答「这天的质地是什么」，第二阶段只需要回答「怎么用格点把它盖出来」。

## 输出契约

`dayphase-grid-hero` 输出的 JSON 直接对应 [`../grid-hero.md`](../grid-hero.md) 里的 schema：

- `version: 1`，`canvas` 固定 `1280 × 384`，`label.show: false`（横幅用途）
- 只输出 JSON，不带代码围栏、注释或解释
- 每层上限 100,000 格点，全场景 220,000

## 使用时的注意事项

- **这两个提示词都要求模型知道私密细节时不要写进产出**。`scene.json` 是公开的，
  一次疏忽就等于把私人信息发布到网上。真正接数据时，脱敏要在送进模型之前完成，
  不能只靠提示词约束。
- 提示词里提到的 `Riso sun`、`Truchet maze`、`Bauhaus blocks`、`Flow reeds`、`Polar orbit`、
  `Aura drift`、`Contour plates`、`Shaded glyphs`、`Overprint`、`Sixfold`、`Lit relief`、
  `Wandering lattice`、`Tide`、`Ephemeris`、`Wind vane`、`Bramble`、`Laid paper`
  对应 [`../../presets/`](../../presets/) 里的同名文件，可以作为「结构统一」的参考。
  照抄外观没有意义，学的是它们如何用少量图层撑住整幅画。
- `canvas.grain` 与 `ink.grain` 是两件事：前者是整张纸的纹理，后者只咬进某一层的墨。
  用了 `mark.shade` 的图层，字符集会被按实测墨量重排——所以按语义选的字符集
  （箭头、制表符、半角假名）不能开 `shade`。
- **字符集只能选一种读法**：`mark.shade` 把 `chars` 当重量（按实测墨量重排），
  `mark.arrow` 把它当一圈方向（按场的坡向选）。两个同时开会被校验拒掉。
- **场景级的东西省略即不生效**：`light` 省略就是 `null`，一盏灯都不点；`canvas.grain` /
  `fibre` / `scanline`、`motion.ease` / `stagger`、`interaction.trail` 默认都是 0。
  所以提示词里才会写「别给一幅已经画完的画开灯」。
- `melt` 是底不是面：`wash.melt > 0` 的图层不能带任何 `depth` 后果，也不能带逐层 `ink.grain`。
