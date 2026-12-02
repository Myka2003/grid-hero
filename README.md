# Grid Hero

一个可配置、会缓慢呼吸的生成式 Grid 画面，用来当个人主页的宽幅 Hero。

纯静态：没有构建步骤、没有依赖、没有后端、没有数据采集。把仓库根目录丢到任何静态托管上就能跑。

![Grid Hero](docs/preview.png)

## 快速开始

```bash
# 本地预览（任意静态服务器都行）
npx serve .
# 或
python3 -m http.server 8000
```

打开 `http://localhost:8000/`。改画面只改 `scene.json`，刷新即可。

## 放到 Glance 主页上

Glance 原生支持 `iframe` widget，不需要改 Glance 源码。等这个仓库发布出公网地址后（例如 GitHub Pages），在 `config/glance.yml` 的页面里加一条：

```yaml
pages:
  - name: Home
    head-widgets:            # 放在所有栏位上方，做成宽幅 Hero
      - type: iframe
        title: Grid Hero
        hide-header: true
        source: https://myka2003.github.io/grid-hero/
        height: 388
    columns:
      - size: full
        widgets:
          - type: hacker-news
```

`head-widgets` 让它横跨整个内容区；`hide-header: true` 去掉 widget 标题条；`height` 是像素高度，按自己的审美调。iframe 是跨域也没关系——这个页面完全自包含。

## 配置

全部可调参数在 [`scene.json`](./scene.json)，字段说明见 [docs/grid-hero.md](docs/grid-hero.md)。

改错了不会白屏也不会崩：校验会拒绝非法值，控制台打印出错字段，画面留底色。

## 验证

```bash
node --test tests/grid-config.test.mjs   # 配置校验 + 渲染核心（8 个测试）
node tests/grid-browser.mjs              # 真实 Chromium 端到端（自己起静态服务器）
GRID_SCREENSHOTS=/tmp/shots node tests/grid-browser.mjs   # 顺便存截图
```

浏览器测试覆盖：自动播放、暂停保持帧、系统「减少动态效果」默认静止、手动播放、离屏停止渲染、非法配置降级、桌面与手机布局不溢出。

需要 Chromium。无沙箱环境加 `CHROMIUM_NO_SANDBOX=1`。

## 结构

```
index.html              入口页面
scene.json              ← 唯一需要改的文件
src/config.mjs          配置校验与默认值
src/renderer.mjs        强度场、形状、格网、逐层渲染
src/hero.mjs            挂载、尺寸自适应、可见性节流的动画循环
src/hero.css            版式与暂停按钮
tests/                  单元测试 + Chromium 端到端 + 测试用静态服务器
docs/grid-hero.md       全部配置字段
```

## 边界

- 这个页面是**公开**的。`scene.json` 和 `images/` 里的东西任何人都能读，不要放私人数据、私人照片或密钥。
- 目前只做视觉，**没有**任何数据映射。心率、运动、情绪之类的接入是后续的事，配置结构留了位置。
- 动画离开视口或切到后台就停，不空转耗电。
