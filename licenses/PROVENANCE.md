# 词库来源与构建方法

这是一套供考研英语阅读练习使用的 5,500 词学习词库。`ky` 是 ECDICT 的考试标签。该来源未标明可核验的官方考研英语大纲版本，5,500 是本应用的学习目标数。

## 词条来源与许可

- 中文释义、原始音标、词形、词频和考试标签取自 Linwei（skywind3000）的 ECDICT 基础版 `ecdict.csv`，固定到提交 `39cfb9672c0906b63569e0453c2e6abfb9ab182a`。CSV 的 SHA-256 为 `d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc`。该仓库发布的 MIT 许可和版权声明原文保存在 [LICENSE-ECDICT.txt](LICENSE-ECDICT.txt)。分发词库时请随附该声明。[固定版本 CSV](https://github.com/skywind3000/ECDICT/blob/39cfb9672c0906b63569e0453c2e6abfb9ab182a/ecdict.csv) · [原仓库许可](https://github.com/skywind3000/ECDICT/blob/39cfb9672c0906b63569e0453c2e6abfb9ab182a/LICENSE)
- ECDICT 说明其内容汇集了 EDictAZ.txt、Linux cdict、带释义的考试词表、网络资料、网友贡献、BNC 词频、NodeBox 和 WordNet 等。释义说明还列出 Wiktionary、Wikipedia、CEDIT、TheFreeDictionary、Google 翻译、FOLDOC、Linguee、Babylon、Urban Dictionary、Plain Text English Dictionary 和屌丝词典等参考来源。源 CSV 没有逐条来源和授权字段，无法把单条释义或读音追溯到特定上游，也未逐条核验这些上游的再分发权利。随附的 MIT 许可记录的是 ECDICT 仓库的发布声明。[固定版本 README](https://github.com/skywind3000/ECDICT/blob/39cfb9672c0906b63569e0453c2e6abfb9ab182a/README.md) · [选词来源](https://github.com/skywind3000/ECDICT/wiki/选词) · [释义来源](https://github.com/skywind3000/ECDICT/wiki/双解释义)
- 英英释义只用于构建时匹配主题。GloVe Wikipedia 2014 + Gigaword 5 的 50 维公开向量也只在本地参与主题评分。所用 Gensim 打包文件的 SHA-256 为 `5c55f98957aa9fed8d2ac5fb1dcff57af3b23c5a3ee7af3f7945f8d49198eb24`。Gensim 元数据标明其许可为 PDDL。产品词库分发中文释义、音标和词形元数据，主题标题、梗概和关键词由本项目原创。[Stanford GloVe](https://nlp.stanford.edu/projects/glove/) · [Gensim 模型元数据](https://github.com/RaRe-Technologies/gensim-data/blob/master/list.json) · [PDDL](https://opendatacommons.org/licenses/pddl/)

## 筛选口径

| 项目 | 数量 |
| --- | ---: |
| 固定 CSV 数据行 | 770,611 |
| 含完整 `ky` 标签的行 | 4,801 |
| `ky` 原始拼写去重后 / 转小写去重后 | 4,801 / 4,801 |
| `ky` 原始大小写混合或全大写的行 | 14 |
| 通过拼写和释义过滤的 `ky` 词条 | 4,794 |
| 入选 `ky` 词条 | 4,790 |
| 入选高考及四、六级补词 | 710 |
| 成品总词条 / 有音标 / 有词形 | 5,500 / 5,491 / 4,470 |

1. 按空白切分考试标签，检查完整的 `ky` 标记。准入拼写为 ASCII 英语小写字母，允许以连字符连接的少量复合词，要求清洗后有中文释义。排除 `Christ`、`Christian`、`Christmas`、`Easter`、`Latin`、`Marxist`、`TV`，保留 `Conservative`、`CORE`、`FAX`、`God`、`Pole`、`Polish`、`Saint` 的可用普通词义并统一为小写。成品含 `handwriting`、`postcard`、`snowstorm` 等连写复合词，连字符形式 `world-wide` 等可出现在 `forms` 中。
2. 对明确列出的区域拼写对，优先保留带 `ky` 的拼写，再取语料排名较高者，同分时按拼写排序。`maneuver` 并入 `manoeuvre`，`farther`、`worse`、`worst` 分别并入 `far`、`bad`、`bad`。有独立常用义或用法的词形可有自己的词条，例如 `thought` 的名词义。同样，`tire`、`tyre` 等保留各自的词义。此流程针对精确重复及列出的常见拼写变体，词义重叠仍可能出现在不同词条中。
3. 补词候选必须含 `gk`、`cet4` 或 `cet6`。先按 BNC 和当代语料库排名估计熟悉度。两个排名有效时，取较好排名的 80%，再加较差排名截断到较好排名三倍后的 20%。只有一个有效排名时乘以 1.25，无有效排名按 100,000。对候选按 `排名 ÷ (1 + 0.18 × 命中标签数 + 0.12 × 高考标签 + 0.25 × 牛津标记 + 0.07 × 柯林斯星级 + 1.50 × 主题关键词 + 1.00 × 连字符复合词)` 从小到大排序。前 355 个补词按总排名取，后 355 个在剩余候选中优先取四、六级词。710 个补词中有 450 个含 `gk`、209 个含 `cet4`、339 个含 `cet6`，标签可重叠。
4. `zh` 保留词典释义、词性和行业标签，解码 HTML 实体，去除标签和控制字符，整理空白和重复行。`ipa` 保留 ECDICT 的音标约定，统一混入的西里尔字母 schwa，并修复少量明显编码问题。缺值存空字符串，共九项。`forms` 选取 ECDICT `exchange` 中有词频记录或反向词元映射支持的时态、分词、复数、比较级和最高级，补充少数常用不规则形式及区域拼写。正文标注以指定词元为准，例如 `thought` 可标作独立名词词条，也可按上下文标作 `think` 的过去式。

## 主题和难度

[plan.json](plan.json) 包含 50 个原创主题，各有 110 个不重复的词元，覆盖 [words.json](words.json) 的全部词条。悬疑、冒险、成长、治愈、科幻各 10 篇。每篇从基于语料排名的三个相对熟悉度区间分配 37 个 `core`、37 个 `intermediate` 和 36 个 `advanced`，适用于阅读分组。难度字段表示本词库内部的语料熟悉度。

构建器结合原创的双语主题词、英英释义中的提示词、中文释义中的主题词、英文词向量和少量体裁提示词打分。5,497 个词有直接词向量。各熟悉度区间先按首选主题与次选主题的分差分配，再在固定容量内交换以改善总体匹配。主题内按分数由高到低排序。每篇既有场景核心词，也有可用于人物行为、对话及情节推进的通用词，叙事中的具体用义由作者确定。

## 重建

需要 Python 3.11+ 和 NumPy。从项目根目录执行 `python tools/build-lexicon.py`。外部源文件下载到系统临时目录，也可通过 `--cache-dir` 指定工作区外的缓存。构建器校验 CSV、原始许可和向量文件的 SHA-256，生成两个 JSON 文件及原始 MIT 许可，并打印计数。主题配置与构建脚本同目录。[构建器](../../tools/build-lexicon.py) · [主题配置](../../tools/build-lexicon.themes.json)
