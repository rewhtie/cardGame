export type Effect =
  /** 把目标尸体转成随从：目标的寄生层数须不低于其当前生命的一半；召唤 / 分裂的敌人不行 */
  | { type: 'convertCorpse' }
  /** 消耗目标敌人的寄生层数（不足时这张牌打不出去；不触发寄生回血） */
  | { type: 'consumeParasite'; amount: number }
  /** 消耗目标全部寄生层数，造成等量伤害（不触发寄生回血） */
  | { type: 'parasiteBurst' }
  | { type: 'devourParasite'; max: number; per: number }
  /** 全场寄生层数合计 ≥ min 时抽 count 张牌 */
  | { type: 'drawIfParasite'; min: number; count: number }
  /** 给目标 status，层数 = max(1, floor(目标寄生层数 / divisor))；目标没有寄生则无事发生，不消耗寄生 */
  | { type: 'parasiteStatus'; status: string; divisor: number }
  /** 把其他存活敌人的寄生层数提升到与目标相同（只升不降） */
  | { type: 'spreadParasite' }
  | { type: 'purgeSelfBuff' }
  /** 目标失去 amount 点力量，到敌人回合结束时恢复（记在 restore:strength） */
  | { type: 'sapStrength'; amount: number }
  /** 熔化：移除目标敌人的全部格挡 */
  | { type: 'meltBlock' }
  /** 自己失去所有格挡 */
  | { type: 'loseBlock' }
  /** 获得等同于本张牌刚造成的伤害（含被格挡吸收的部分）的格挡 */
  | { type: 'blockFromDamage' }
  /** 透支：立刻失去 amount 点力量，直到下个回合结束前（下回合结束时恢复） */
  | { type: 'overdraft'; amount: number }
  /** 往指定牌堆置入任意牌（状态牌、诅咒牌等）；抽牌堆为随机位置 */
  | { type: 'addCard'; cardId: string; count: number; to: 'discard' | 'draw' | 'hand' }
  /** 代价：能量 / 抽牌 = 下个回合开始时减少；力量 / 敏捷 = 立刻失去，下个回合结束时恢复 */
  | { type: 'penalty'; stat: 'energy' | 'draw' | 'strength' | 'dexterity'; amount: number }
  /** 偷取目标敌人的最大生命值给自己（本场战斗有效，敌人最低留 1） */
  | { type: 'stealMaxHp'; amount: number }
  /** perX：数值 × 本次打出时的 X（花掉的全部能量 + 附魔加成） */
  /** woundBonus：三个牌堆（手牌 / 抽牌堆 / 弃牌堆）里每有一张伤口，伤害 +woundBonus */
  /** perStack：伤害基数 += 玩家身上该状态的层数 × per，结算完后清零该状态 */
  | {
      type: 'damage'
      amount: number
      perX?: boolean
      /** 段数：同一数值连续打 hits 次（每段单独结算力量 / 易伤 / 格挡等），缺省 1 */
      hits?: number
      woundBonus?: number
      perStack?: { status: string; per: number }
      /** 玩家生命不高于一半时，基数改用 lowHp.amount */
      lowHp?: { amount: number }
      /** 基数 += 目标敌人身上该状态的层数 × per；after 决定结算后该状态怎么处理：keep 保留 / clear 清除 / double 层数翻倍（缺省） */
      perTargetStatus?: { status: string; per: number; after?: 'keep' | 'clear' | 'double' }
      /** 目标敌人有格挡时，基数 += bonus */
      ifTargetBlock?: { bonus: number }
      /** 基数 += 本回合已打出的攻击牌数（含这张）× per */
      perAttackPlayed?: { per: number }
      /** 基数改为场上（玩家 + 存活敌人）所有增益的层数总和；总和为 0 时用 amount 兜底 */
      buffTotal?: boolean
      /** 基数改为玩家当前最大生命值的 pct%（四舍五入），amount 忽略 */
      maxHpPct?: number
    }
  /** 本回合已打出的攻击牌数（含这张）≥ min 时，抽 count 张牌 */
  | { type: 'drawIfAttacks'; min: number; count: number }
  /** 把目标敌人身上某状态的层数乘以 factor；没有该状态则无事发生 */
  | { type: 'multiplyStatus'; status: string; factor: number }
  | { type: 'block'; amount: number; perX?: boolean }
  | { type: 'draw'; count: number }
  | { type: 'gainEnergy'; amount: number }
  /** temp：仅对自身有效，层数在玩家回合结束时失去 */
  | {
      type: 'applyStatus'
      status: string
      stacks: number
      to: 'self' | 'target' | 'allEnemies'
      temp?: boolean
      /** 卡面写成「获得 N 层X」而不是展开状态说明（层数本身有意义、会自己衰减的状态用） */
      asStacks?: boolean
    }
  | { type: 'heal'; amount: number }
  /** 玩家失去生命：无视格挡 */
  | { type: 'loseHp'; amount: number }
  | { type: 'lifeOverload' }
  /** 整局最大生命变为 1，当前生命压至 1（不能复活）；极限、俱焚由卡牌另行 applyStatus */
  | { type: 'mentalOverload' }
  | { type: 'sensoryOverload'; per: number }
  /** 把 count 张伤口置入弃牌堆 */
  | { type: 'addWound'; count: number }
  /** 消耗手牌 / 弃牌堆中所有伤口，每张按 gain 结算 per 点收益 */
  | {
      type: 'exhaustWounds'
      from: 'hand' | 'discard'
      gain: 'block' | 'gash' | 'gashAll' | 'draw' | 'damage' | 'damageAll'
      per: number
    }
  /** 三个牌堆（手牌 / 抽牌堆 / 弃牌堆）里每有一张伤口，给予 per 层状态 */
  | { type: 'woundStatus'; status: string; per: number; to: 'self' | 'target' | 'allEnemies' }
  /** 把 count 张非伤口牌放进手牌：from 为弃牌堆时取最近进入的，为抽牌堆时取最上面的（不洗牌，伤口留在原处） */
  | { type: 'fetch'; from: 'discard' | 'draw'; count: number }
  /** 打出时选手牌里的一张状态牌消耗（playCard 必须带 pick）；本身不结算，由 playCard 处理 */
  | { type: 'exhaustStatusCard' }
  /** 打出后让玩家做一次选择（净化 / 复制 / 预知 / 发现）；count 为消耗张数 / 查看张数 / 候选张数 */
  | { type: 'choose'; mode: 'exhaust' | 'copy' | 'scry' | 'discover' | 'retrieve'; count: number }
  /**
   * 从 from 指定的牌堆里消耗符合 kind 的牌（进消耗牌堆）；count 缺省 = 全部。
   * kind：wound 伤口 / status 状态牌（含伤口）/ curse 诅咒牌 / other 其余的牌 / any 任意牌。
   * 先后顺序：手牌从左、抽牌堆从顶、弃牌堆从最近进入的；from 为 all 时依次为手牌、抽牌堆、弃牌堆。
   */
  | { type: 'exhaustCards'; from: 'hand' | 'draw' | 'discard' | 'all'; kind: 'wound' | 'status' | 'curse' | 'other' | 'any'; count?: number
      /** 每消耗一张牌就结算一遍这些效果（如每张造成 6 点伤害、抽 1 张牌、回 1 点能量） */
      perCard?: Effect[]
    }
  /** 弃掉全部手牌，再抽同样数量（+extra）的牌 */
  | { type: 'redraw'; extra: number }
  /** 把弃牌堆洗进抽牌堆 */
  | { type: 'reshuffle' }
  /** 抽牌堆全部置入弃牌堆（不算丢弃） */
  | { type: 'dumpDraw' }
  /** 抽牌堆与弃牌堆互换 */
  | { type: 'swapPiles' }
  /** 手牌、弃牌堆、消耗堆的牌全部洗入抽牌堆；topdeck：之后可选 1 张置于抽牌堆顶 */
  | { type: 'recycleAll'; topdeck?: boolean }
  /** 目标敌人的意图是攻击时，获得等同其单段伤害的格挡 */
  | { type: 'blockByIntent' }
  /** 前面的伤害击杀了目标，则获得金币 */
  | { type: 'goldIfKill'; gold: number }
  /** 获得一瓶随机药水（战斗外由整局结算进药水栏） */
  | { type: 'gainPotion' }
  /** 无视费用，打出抽牌堆顶的一张牌；由 playCard 处理 */
  | { type: 'playTop' }

/** 稀有度：白卡 < 蓝卡 < 金卡；诅咒牌、状态牌只能由事件获得 */
export type Rarity = 'white' | 'blue' | 'gold' | 'curse' | 'status'

export interface CardDef {
  id: string
  rarity: Rarity
  /** 插图（emoji 占位，缺省时按攻击/技能显示默认图标） */
  icon?: string
  name: string
  /** 'X' 表示消耗全部剩余能量 */
  cost: number | 'X'
  /** allEnemies：不需要选目标，以目标为对象的效果对每只存活敌人各结算一次 */
  target: 'enemy' | 'self' | 'allEnemies'
  /** 攻击/技能打出后进弃牌堆；能力牌打出后不进任何牌堆 */
  kind: 'attack' | 'skill' | 'power'
  /** 打出后进消耗牌堆（能力牌无效） */
  exhaust?: boolean
  replay?: boolean
  /** 成功打出后从本局牌组永久移除这一张，不进入任何牌堆 */
  oneShot?: boolean
  /** 虚无：回合结束时若还在手牌中，被消耗（优先于保留） */
  ethereal?: boolean
  /** 保留：回合结束时留在手牌里 */
  retain?: boolean
  /** 每在手中停留（保留）一回合，伤害 +n；蓄势用，按战斗实例各自累积 */
  retainGrow?: number
  /** 全场存活敌人的寄生层数合计达到该值时，这张牌免费打出 */
  freeIfParasiteTotal?: number
  /** 玩家身上有剑意时，这张牌免费打出（不消耗剑意；伤害随剑意层数的牌自己会消耗） */
  freeIfSwordIntent?: boolean
  /** 玩家每有 1 层剑意，这张牌费用 -N（最低 0，不消耗剑意） */
  swordIntentDiscount?: number
  /** 无法打出（状态牌 / 诅咒牌） */
  unplayable?: boolean
  /** 手牌中有此类牌时，只能打出同样带此标记的牌 */
  mustPlayFirst?: boolean
  /** 回合结束时若在手牌中，玩家失去这么多生命 */
  endTurnLoseHp?: number
  /** 回合结束时若在手牌中，玩家失去这么多金币（最低到 0） */
  endTurnLoseGold?: number
  /** 抽到这张牌时，玩家失去这么多能量（最低到 0） */
  drawLoseEnergy?: number
  /** 回合结束时每张在手牌中的此牌，向弃牌堆生成一张自身（本次新生成的不触发） */
  endTurnReplicate?: boolean
  effects: Effect[]
  /** 卡面文字；X 牌用 {x} 占位，显示时由 cardText 展开 */
  text: string
  /** 手写的升级版：火堆锻造时覆盖到原卡上；缺省则按通用规则自动加数值 */
  upgraded?: Partial<Pick<CardDef, 'cost' | 'target' | 'kind' | 'exhaust' | 'oneShot' | 'ethereal' | 'retain' | 'retainGrow' | 'effects' | 'text'>>
  /** 增量：每打出一次，卡面数值 +grow（战斗实例各自累积） */
  grow?: number
  /** 固有：每场战斗第一回合必定抽上手，不改费用 */
  innate?: boolean
  /** 牌组里记的附魔名（enchants.ts 的键）；只用于界面呈现，引擎不读 */
  enchant?: string
  /** X 牌被附魔后累积的 X 加成 */
  xBonus?: number
  /** 进化：这张牌累计打出 plays 次后（战斗胜利时结算）变成 into；只由卡牌自己声明 */
  evolve?: { plays: number; into: string }
  /** 可成长：只有剑圣职业牌带此标记，其余职业牌、无色牌不计成长 */
  growth?: boolean
  /** 熟练：没有 evolve 的牌累计打出 MASTER_PLAYS 次后，伤害 +2、格挡 +2（由 resolveCards 按 ~N 进度补上） */
  mastered?: boolean
}

/** 一个回合里的单个动作 */
export type IntentAction =
  /** hits：多段攻击，每段独立结算伤害（缺省 1 段） */
  | { type: 'attack'; damage: number; hits?: number; grow?: number; selfStun?: number; addCards?: { cardId: string; count: number; to?: 'discard' | 'draw' } }
  /** selfAndAlly：自身与相邻队友（右侧优先，没有则左侧） */
  | { type: 'defend'; block: number; target?: 'self' | 'allAllies' | 'selfAndAlly' }
  | { type: 'heal'; amount: number; target?: 'self' | 'allAllies' | 'selfAndAlly' }
  | { type: 'shareLife' }
  | { type: 'sacrificeExplosion' }
  | { type: 'explode'; damage: number }
  | { type: 'revive' }
  /** 保护相邻队友：它受到的伤害全部转由自身承担，持续到自身下次行动前 */
  | { type: 'protect' }
  /** 同族死亡后追加的遗志重击：攻击后自身碎裂（运行时追加，不在数据里配置） */
  | { type: 'deathStrike'; damage: number }
  /** 死亡分裂的分身有同伴阵亡后改为合体：本体按 ratio 复活（运行时替换，不在数据里配置） */
  | { type: 'regroup'; ratio: number }
  /** 给玩家上状态；all 表示全场（玩家与所有存活敌人，含自己） */
  | { type: 'debuff'; status: string; stacks: number; target?: 'all' }
  /** 给自己上状态；selfAndAlly 同时给相邻队友；untilNextAction 表示持续到持有者下次行动前 */
  | { type: 'buff'; status: string; stacks: number; target?: 'self' | 'selfAndAlly'; untilNextAction?: boolean }
  /** 往玩家指定牌堆塞牌；缺省为弃牌堆，抽牌堆随机插入 */
  | { type: 'addCards'; cardId: string; count: number; to?: 'discard' | 'draw' }
  /** 什么都不做（蓄力） */
  | { type: 'idle' }
  /** 召唤一只敌人，追加到敌人列表末尾；同时存活已满时落空 */
  | { type: 'summon'; enemy: EnemyDef }
  /** 偷走玩家金币，存在这只敌人身上；它死亡时归还 */
  | { type: 'steal'; amount: number }
  /** 逃离战斗 */
  | { type: 'flee' }

/** 敌人一回合的意图：主动作决定图标与预览，also 里的动作在主动作之后依次执行 */
export type Intent = IntentAction & { also?: IntentAction[] }

export interface EnemyStunPhase {
  removeStatuses?: string[]
  startStatuses?: Record<string, number>
  intents: Intent[]
  loopFrom?: number
  evenTurnActions?: IntentAction[]
}

export interface EnemyHpPhase {
  /** 剩余生命比例不高于此值时切换一次 */
  threshold: number
  name?: string
  icon?: string
  removeStatuses: string[]
  startStatuses?: Record<string, number>
  intents: Intent[]
  loopFrom?: number
  /** 本阶段偶数次行动，在主意图之后追加 */
  evenTurnActions?: IntentAction[]
}

export interface EnemyDef {
  id: string
  name: string
  /** 模型图标（emoji 占位） */
  icon?: string
  iconColor?: string
  maxHp: number
  /** 威胁值：普通战斗按楼层预算组怪时用，意图和数值不随楼层变，难度只靠"出哪些怪、出几只"；缺省不会被抽到 */
  threat?: number
  intents: Intent[]
  /** 意图走到末尾后回到第几个（缺省 0，整体循环） */
  loopFrom?: number
  /** 开战时自带的状态（被动机制） */
  startStatuses?: Record<string, number>
  /** 玩家回合开始、旧状态衰减后，补到指定层数 */
  playerTurnStatuses?: Record<string, number>
  evenTurnActions?: IntentAction[]
  hpPhase?: EnemyHpPhase
  /** 第一次实际跳过眩晕行动后，永久切换意图 */
  stunPhase?: EnemyStunPhase
  /** 数值较大的敌人先行动，同优先级保持队列顺序 */
  actionPriority?: number
  nativeStage?: number
  /** 同族有成员真正死亡时，存活的自己在本次意图后追加这么多伤害的重击，然后碎裂 */
  deathStrike?: number
  /** 按预算组怪时只单独出场：不补其他怪，也不被补进别的组合（固定遭遇不受限） */
  solo?: boolean
  family?: string
  deathHealFamily?: boolean
  delayedExplosion?: boolean
  revival?: { limit: number; hpRatio: number }
  /** 生命降到一半以下时分裂出的敌人，按顺序追加（需要配合 split 状态） */
  splitInto?: EnemyDef[]
  /** 死亡时分裂出的敌人（各带自己的满血，本体不留尸体）；见 effects 的 deathSplits */
  splitOnDeath?: EnemyDef[]
  /** 死亡分裂的合体：分身有同伴阵亡后改为合体意图，轮到它行动时分身全部消失，本体按 hpRatio + 每只存活分身 perClone 复活并从第一个意图重来；每次分裂少一只，分不出来时真正死亡 */
  regroup?: { hpRatio: number; perClone?: number }
}

/** 固定遭遇：楼层在 [minFloor, maxFloor] 内的普通战斗有一定概率直接出这一组 */
export interface EncounterDef {
  stage?: number
  /** 命中楼层时直接出这一组的概率；缺省 0.5 */
  chance?: number
  role?: 'monster' | 'elite' | 'boss'
  id: string
  name: string
  enemies: EnemyDef[]
  minFloor: number
  maxFloor: number
}

/** 等待玩家做出的选择；期间只能 resolve */
export type Pending =
  | { kind: 'exhaust'; count: number; statusOnly?: boolean }
  | { kind: 'copy' }
  /** cards 为抽牌堆顶部的牌（自顶向下） */
  | { kind: 'scry'; cards: string[] }
  | { kind: 'discover'; options: string[] }
  /** 未知芯片：开战三选一无色牌，选中的牌本场战斗免费 */
  | { kind: 'chip'; options: string[] }
  /** 从弃牌堆挑 count 张放回手牌；cards 为候选牌 id，slots 为它们在弃牌堆里的位置 */
  | { kind: 'retrieve'; count: number; cards: string[]; slots: number[] }
  /** 遗弃徽章：可选 0~1 张刚弃掉的牌放回手牌 */
  | { kind: 'recover'; cards: string[] }
  /** 未知公式+：可选 0~1 张抽牌堆里的牌置于顶部；cards 按名字排序（不泄露牌序），slots 为它们在抽牌堆里的位置 */
  | { kind: 'topdeck'; cards: string[]; slots: number[] }

export type Phase = 'player' | 'enemy' | 'won' | 'lost'

export interface PlayerState {
  hp: number
  maxHp: number
  block: number
  energy: number
  maxEnergy: number
  statuses: Record<string, number>
}

export interface EnemyState {
  def: EnemyDef
  pendingExplosion?: { damage: number; dueTurn: number }
  deathHandled?: boolean
  deathOrder?: number
  revivesUsed?: number
  revivedTurn?: number
  /** 已追加遗志重击，下次行动打完后碎裂 */
  strikePending?: boolean
  /** 正在保护的队友下标（保护持续到自身下次行动前） */
  guarding?: number
  /** 本张牌结算期间被玩家攻击命中过（时机据此判断），出牌结算完清除 */
  struck?: boolean
  hp: number
  block: number
  intentIndex: number
  /** 已行动次数：意图下标与递增攻击的累计伤害都由它推出 */
  turns?: number
  /** 召唤 / 分裂产生的敌人，以及分裂掉的本体：死后不留尸体（界面不再显示） */
  vanishOnDeath?: boolean
  /** 已执行过死亡分裂，避免重复触发 */
  deathSplit?: boolean
  /** 合体机制：本体已分裂的次数（决定下次分裂少几只） */
  splitsDone?: number
  /** 合体机制：分身所属本体的下标 */
  splitParent?: number
  /** 已切换生命阶段；不会因回血退回 */
  phaseChanged?: boolean
  stunPhaseChanged?: boolean
  /** 龟缩本能：距上次龟缩累计失去的生命 */
  shellLost?: number
  /** 被打入龟缩，下次行动改为龟缩意图（荆棘 + 格挡），不推进原意图 */
  shellPending?: boolean
  /** 环境改造：累计未受到伤害的自身行动次数（受伤不清零，爆发后清零） */
  quietTurns?: number
  /** 环境改造：已爆发的次数，决定下次全场施加的层数 */
  reformBursts?: number
  /** 环境改造：上次自身行动之后受到过伤害（含被格挡） */
  hurtSinceAction?: boolean
  /** 被偷取后的最大生命值；缺省取 def.maxHp */
  maxHpOverride?: number
  statuses: Record<string, number>
  /** 偷走的玩家金币；死亡时归还 */
  stolenGold?: number
  /** 已逃离战斗 */
  fled?: boolean
}

export interface BattleState {
  turn: number
  phase: Phase
  player: PlayerState
  /** 敌人列表；死亡的敌人保留在原位（hp <= 0），以保证下标稳定 */
  enemies: EnemyState[]
  /** 卡牌定义表，引擎不直接依赖 data 目录 */
  cards: Readonly<Record<string, CardDef>>
  /** 本场战斗各牌实例的进化累计次数（键为实例 id，含牌组原有进度） */
  evolveCounts?: Record<string, number>
  /** 开战时的永久牌组；实例位置在本场战斗中保持不变 */
  originalDeck?: string[]
  deckOrigins?: Record<string, number>
  removedDeckIndices?: number[]
  pendingOneShotCards?: string[]
  /** 重放保存首次出牌的 X 值，跨选牌暂停时不重新读取能量。 */
  pendingReplays?: { card: CardDef; cardId: string; x: number; enemyIndex: number; statusPicked?: boolean }[]
  /** 自损 / 自减益效果：等这张牌的重放链全部结算完再结算，免得重放被自己的代价削掉伤害 */
  deferredSelfHarm?: { card: CardDef; cardId: string; effect: Effect; x: number; enemyIndex: number }[]
  /** 透支记账：每笔记录打出的回合与扣掉的力量 / 敏捷，到「下一回合结束」各自恢复，互不影响 */
  overdraftDue?: { turn: number; strength: number; dexterity: number }[]
  /** 俱焚：等待选择结束后才消耗并抽牌的牌；exhaust 为 false 表示该牌已不在任何牌堆（一次性等），只抽牌 */
  pendingBlazeCards?: { cardId: string; exhaust: boolean }[]
  /** 永久最大生命变更（精神过载）：run.ts 在 battleAction 里即时同步到整局后清除，只记录一次变更不锁死之后的上限增长 */
  permanentMaxHp?: number
  /** 本回合已打出的攻击牌数（剑心用；每回合开始清零，不跨战斗） */
  turnAttacks?: number
  /** 本回合已打出的技能牌数（剑鞘用；每回合开始清零） */
  turnSkills?: number
  /** 本回合是否已经触发过「弃牌」类遗物（遗弃徽章） */
  turnDiscarded?: boolean
  /** 效果结算中刚被主动弃掉的牌，由 battle 在结算完后统一交给遗物钩子 */
  discarded?: string[]
  /** 斩杀标记：出牌开始时清零，玩家出牌造成的伤害把敌人打死时置 true（蜕变等"斩杀"效果读取） */
  cardKill?: boolean
  /** 最近一次攻击效果造成的伤害总和（含被格挡部分），供「按造成伤害获得格挡」使用 */
  lastDamage?: number
  /** 友方随从：占据一具敌人尸体（enemyIndex）；血量 <= 0 即消失（保留在数组里以保证下标稳定） */
  minions?: { hp: number; enemyIndex: number }[]
  /** 本回合已指挥过的随从下标 */
  commanded?: number[]
  drawPile: string[]
  hand: string[]
  discardPile: string[]
  exhaustPile: string[]
  handSize: number
  /** 本场战斗生效的遗物 id */
  relics: string[]
  /** 遗物的计数 / 标记，按遗物 id 存放（如钢笔尖的攻击牌计数）；跨战斗保留 */
  relicState: Record<string, number>
  rngState: number
  /** 玩家金币（战斗开始时带入，结束时回写） */
  gold: number
  /** 待玩家完成的选择 */
  pending?: Pending
  /** 发现可抽取的候选牌 id（通常是角色的奖励卡池） */
  discoverPool?: string[]
  /** 本回合被「发现」置零费用的牌实例，回合结束时恢复 */
  discovered?: string[]
  /** 杂货店塞进手牌、第一次打出免费的牌实例；打出后恢复原费用 */
  freeOnce?: string[]
  /** 未知芯片的候选牌（无色奖励池） */
  chipPool?: string[]
  /** 未知芯片本场选中的牌：base 为原牌 id（战后可加入牌组），instance 为战斗中的免费实例 */
  chipCard?: { base: string; instance: string }
  /** 本场由玩家卡牌、自身状态或遗物生成的状态牌累计张数，不含敌方塞牌 */
  playerGeneratedStatuses?: number
  /** 战斗中生成的牌实例计数 */
  spawned?: number
  /** 本场战斗获得、尚未放进药水栏的药水 */
  newPotions?: string[]
  /** 战斗以敌人全部离场（含逃跑）收尾，没有奖励 */
  escaped?: boolean
}

export type Action =
  /** target：目标敌人下标；单体攻击牌缺省时打第一只存活的敌人 */
  | { type: 'playCard'; handIndex: number; target?: number; pick?: number }
  | { type: 'endTurn' }
  /** 完成待选：picks 为手牌 / 抽牌堆顶 / 候选的下标 */
  | { type: 'resolve'; picks: number[] }
  /** 使用药水：投掷类需要 target（敌人下标），缺省时打第一只存活的敌人 */
  | { type: 'usePotion'; potionId: string; target?: number }
  /** 作弊：直接对所有敌人造成指定伤害 */
  /** 指挥牌：让一只随从格挡 / 攻击 / 奉献 */
  | { type: 'command'; minion: number; choice: 'block' | 'attack' | 'devote' }
  | { type: 'cheatDamage'; amount: number }
  | { type: 'cheatDraw'; count: number }
  | { type: 'cheatEnergy'; amount: number }
  /** 作弊：给玩家（enemyIndex 忽略）或指定敌人加状态层；负数为扣层，扣光即移除 */
  | { type: 'cheatStatus'; side: Side; enemyIndex: number; status: string; stacks: number }

export type Side = 'player' | 'enemy'

export type GameEvent =
  | { type: 'cardsEnchanted'; cards: { from: string; to: string }[] }
  | { type: 'cardsEvolved'; cards: { from: string; to: string }[] }
  /** 成长进度推进但还没成长：to 是带新进度的牌 id（火堆训练用，播裂痕加深的表现） */
  | { type: 'cardsTrained'; cards: { from: string; to: string }[] }
  | { type: 'cardPlayed'; cardId: string; handIndex: number }
  | { type: 'potionGained'; potionId: string }
  | { type: 'potionUsed'; potionId: string; enemyIndex?: number }
  | {
      type: 'damageDealt'
      target: Side
      amount: number
      blocked: number
      enemyIndex?: number
      /** 命中瞬间的演出信息；amount 仍只记录真正扣掉的生命。 */
      kill?: { oneShot: boolean; overkill: boolean }
      exactBlock?: boolean
      reflected?: boolean
    }
  | { type: 'blockGained'; target: Side; amount: number; enemyIndex?: number }
  | { type: 'cardDrawn'; cardId: string }
  | { type: 'reshuffled' }
  | { type: 'energyGained'; amount: number }
  | { type: 'handDiscarded'; count: number }
  /** 非出牌导致的弃牌 / 消耗（仅用于演出） */
  | { type: 'cardDiscarded'; cardId: string }
  | { type: 'cardExhausted'; cardId: string }
  | { type: 'cardRemoved'; cardId: string }
  | { type: 'perfectBlock' }
  | { type: 'statusApplied'; target: Side; status: string; stacks: number; enemyIndex?: number }
  | { type: 'statusRemoved'; target: Side; status: string; enemyIndex?: number }
  | { type: 'healed'; target: Side; amount: number; enemyIndex?: number }
  /** 战斗外玩家最大生命值增长（火堆扎根等）：播放全屏特效，不回血 */
  | { type: 'maxHpGained'; amount: number }
  /** 战斗内玩家最大生命值上限被扣除（讹）：上限回落后当前生命同步压低 */
  | { type: 'maxHpDrained'; amount: number; blocked: number }
  /** 战斗外玩家失去生命（事件代价 / 结果）：播放与回血对应的全屏受伤特效；战斗内扣血走 damageDealt */
  | { type: 'hpLost'; amount: number }
  | { type: 'statusTriggered'; target: Side; status: string; enemyIndex?: number }
  /** 手牌里的牌在回合结束时生效（灼伤等）：先演这个，再演随后的扣血 */
  | { type: 'cardTriggered'; cardId: string }
  | { type: 'cardEnchantGrew'; cardId: string }
  /** 获得遗物；heal 为获得时回复 / 增加的生命；cards 为被遗物改动的牌（from -> to），用于播放升级 / 附魔动画 */
  | { type: 'relicGained'; id: string; cards?: { from: string; to: string }[]; heal?: number }
  | { type: 'relicLost'; id: string }
  /** 火堆锻造：升级了的牌，播放与遗物升级相同的摇晃换牌动画 */
  | { type: 'cardsUpgraded'; cards: { from: string; to: string }[] }
  | { type: 'turnStarted'; turn: number }
  | { type: 'enemyActed'; intent: Intent; enemyIndex: number }
  | { type: 'enemyExplosionPending'; enemyIndex: number; damage: number }
  | { type: 'enemyExploded'; enemyIndex: number; damage: number }
  | { type: 'enemyRevived'; enemyIndex: number; amount: number }
  /** 战斗中置入牌（默认弃牌堆）；战斗外为加入永久牌组 */
  | { type: 'cardAdded'; cardId: string; count: number; to?: 'discard' | 'draw' | 'hand' }
  | { type: 'enemySpawned'; enemyIndex: number }
  | { type: 'enemySplit'; enemyIndex: number; spawned: number[] }
  | { type: 'goldStolen'; amount: number; enemyIndex: number }
  /** 手牌里的牌在回合结束时让玩家失去金币（欠条） */
  | { type: 'goldLost'; amount: number }
  | { type: 'goldReturned'; amount: number }
  | { type: 'enemyFled'; enemyIndex: number }
  | { type: 'maxHpStolen'; amount: number; enemyIndex: number }
  | { type: 'minionRaised'; enemyIndex: number }
  | { type: 'minionDied'; minion: number }
  | { type: 'commanded'; minion: number; choice: 'block' | 'attack' | 'devote' }
  | { type: 'battleEnded'; result: 'won' | 'lost' }
  | { type: 'invalidAction'; reason: string }

export interface DispatchResult {
  state: BattleState
  events: GameEvent[]
  /** 回合结束时：敌人行动完、新回合尚未开始（还没抽牌）的中间状态，供界面先演出敌人行动 */
  pre?: BattleState
}

export interface BattleConfig {
  seed: number
  deck: string[]
  /** 本场战斗的敌人；单个敌人可用 enemy 简写 */
  enemies?: EnemyDef[]
  enemy?: EnemyDef
  cards: Record<string, CardDef>
  playerMaxHp?: number
  /** 当前血量，缺省为满血；用于跨战斗继承 */
  playerHp?: number
  maxEnergy?: number
  handSize?: number
  /** 持有的遗物 id */
  relics?: string[]
  /** 发现的候选牌 */
  /** 未知芯片的候选牌 */
  chipPool?: string[]
  discoverPool?: string[]
  /** 带入战斗的玩家金币 */
  playerGold?: number
  /** 遗物的跨战斗计数，战斗结束后由整局回写 */
  relicState?: Record<string, number>
  /** 圣痕献祭的能力牌：开战时结算它的效果 */
  stigmaCard?: string
}
