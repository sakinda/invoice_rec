<template>
  <div class="w-full min-w-0 flex flex-col gap-4">
    <!-- 加载态 -->
    <div
      v-if="loadingDb && !db"
      class="bg-white border border-[color:var(--rf-border)] rounded-[12px] py-16 flex flex-col items-center justify-center gap-3 text-[color:var(--rf-text-muted)]"
    >
      <div class="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
      <div class="text-sm">正在加载发票统计数据库...</div>
    </div>

    <!-- 数据库未同步或加载出错 -->
    <div
      v-else-if="dbError || dbMissing"
      class="bg-white border border-[color:var(--rf-border)] rounded-[12px] p-8 flex flex-col items-center justify-center text-center gap-3"
    >
      <div class="text-base font-semibold text-[color:var(--rf-text)]">
        {{ dbMissing ? '尚未在云端找到 invoice_db.json' : '加载统计数据库失败' }}
      </div>
      <div class="text-sm text-[color:var(--rf-text-muted)] max-w-md leading-relaxed">
        {{
          dbMissing
            ? '请先在 Mac 端运行建库脚本并等待同步上传至 Cloudflare R2 后刷新。'
            : dbError
        }}
      </div>
      <el-button type="primary" :loading="loadingDb" @click="loadDb(true)">
        重新加载
      </el-button>
    </div>

    <!-- 主统计内容 -->
    <template v-else-if="db">
      <!-- 多条件筛选栏 -->
      <div class="bg-white border border-[color:var(--rf-border)] rounded-[12px] p-3.5 shadow-[var(--rf-shadow-card)] flex flex-col gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <!-- 年份 -->
          <el-select
            v-model="selectedYear"
            class="!w-[116px] shrink-0"
            size="default"
            placeholder="年份"
          >
            <el-option label="全部年份" value="all" />
            <el-option
              v-for="y in availableYears"
              :key="y"
              :label="`${y} 年`"
              :value="y"
            />
          </el-select>

          <!-- 月份 -->
          <el-select
            v-model="selectedMonth"
            class="!w-[110px] shrink-0"
            size="default"
            placeholder="月份"
          >
            <el-option label="全部月份" value="all" />
            <el-option
              v-for="m in MONTHS"
              :key="m"
              :label="`${Number(m)} 月`"
              :value="m"
            />
          </el-select>

          <!-- 大类 -->
          <el-select
            v-model="selectedCategory"
            class="!w-[144px] shrink-0"
            size="default"
            placeholder="大类"
          >
            <el-option label="全部分类" value="all" />
            <el-option
              v-for="cat in categoryList"
              :key="cat"
              :label="cat"
              :value="cat"
            />
          </el-select>

          <!-- 搜索框 -->
          <el-input
            v-model="searchQuery"
            clearable
            size="default"
            placeholder="搜索供应商、用途、发票号..."
            class="flex-1 min-w-[180px]"
          />
        </div>

        <!-- 第二行：时间口径 + 快捷筛选 + 刷新 -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[color:var(--rf-border)]">
          <div class="flex items-center gap-2 flex-wrap">
            <div class="inline-flex items-center p-0.5 rounded-lg bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)]">
              <button
                type="button"
                class="px-2.5 py-1 text-sm rounded-md transition-colors whitespace-nowrap"
                :class="
                  dateBasis === 'invoice'
                    ? 'bg-white text-[color:var(--rf-text)] font-medium shadow-xs'
                    : 'text-[color:var(--rf-text-muted)] hover:text-[color:var(--rf-text)]'
                "
                @click="dateBasis = 'invoice'"
              >
                按开票日期
              </button>
              <button
                type="button"
                class="px-2.5 py-1 text-sm rounded-md transition-colors whitespace-nowrap"
                :class="
                  dateBasis === 'archive'
                    ? 'bg-white text-[color:var(--rf-text)] font-medium shadow-xs'
                    : 'text-[color:var(--rf-text-muted)] hover:text-[color:var(--rf-text)]'
                "
                @click="dateBasis = 'archive'"
              >
                按归档月份
              </button>
            </div>

            <el-button
              v-if="unclassifiedInScopeCount > 0"
              size="small"
              class="!ml-0"
              :type="selectedCategory === '待分类' ? 'primary' : 'default'"
              :plain="selectedCategory === '待分类'"
              @click="toggleUnclassified"
            >
              待分类 ({{ unclassifiedInScopeCount }})
            </el-button>

            <el-button
              v-if="missingVendorInScopeCount > 0 || onlyMissingVendor"
              size="small"
              class="!ml-0"
              :type="onlyMissingVendor ? 'primary' : 'default'"
              :plain="onlyMissingVendor"
              @click="toggleMissingVendor"
            >
              无供应商 ({{ missingVendorInScopeCount }})
            </el-button>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <el-button
              v-if="hasActiveFilters"
              size="small"
              class="!ml-0"
              @click="resetFilters"
            >
              重置
            </el-button>
            <el-button
              size="small"
              class="!ml-0"
              :disabled="filteredRecords.length === 0"
              @click="handleExportExcel"
            >
              导出 Excel
            </el-button>
            <el-button
              size="small"
              class="!ml-0"
              :loading="loadingDb"
              @click="loadDb(true)"
            >
              刷新
            </el-button>
          </div>
        </div>
      </div>

      <!-- 4 个核心 KPI 卡片 -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="bg-white border border-[color:var(--rf-border)] rounded-[12px] p-4 shadow-[var(--rf-shadow-card)] min-w-0">
          <div class="text-sm text-[color:var(--rf-text-muted)]">筛选总支出 (TTC)</div>
          <div class="text-xl sm:text-2xl font-semibold text-[color:var(--rf-text)] tabular-nums mt-1 truncate">
            {{ formatEur(kpi.totalTtc) }}
          </div>
          <div class="text-xs sm:text-sm text-[color:var(--rf-text-muted)] tabular-nums mt-1 truncate">
            HT {{ formatEur(kpi.totalHt) }}
          </div>
        </div>

        <div class="bg-white border border-[color:var(--rf-border)] rounded-[12px] p-4 shadow-[var(--rf-shadow-card)] min-w-0">
          <div class="text-sm text-[color:var(--rf-text-muted)]">TVA 总额</div>
          <div class="text-xl sm:text-2xl font-semibold text-[color:var(--rf-text)] tabular-nums mt-1 truncate">
            {{ formatEur(kpi.totalTva) }}
          </div>
          <div class="text-xs sm:text-sm text-[color:var(--rf-text-muted)] tabular-nums mt-1 truncate">
            {{ kpi.tvaCoverage > 0 ? `平均税率 ${kpi.avgTvaRate.toFixed(1)}%` : '待补全 Excel 税额' }}
          </div>
        </div>

        <div class="bg-white border border-[color:var(--rf-border)] rounded-[12px] p-4 shadow-[var(--rf-shadow-card)] min-w-0">
          <div class="text-sm text-[color:var(--rf-text-muted)]">计入统计单据</div>
          <div class="text-xl sm:text-2xl font-semibold text-[color:var(--rf-text)] tabular-nums mt-1">
            {{ kpi.count }} 张
          </div>
          <div class="text-xs sm:text-sm text-[color:var(--rf-text-muted)] tabular-nums mt-1 truncate">
            {{ kpi.avoirCount > 0 ? `含 ${kpi.avoirCount} 张冲销单` : `共 ${kpi.vendorCount} 家供应商` }}
          </div>
        </div>

        <div class="bg-white border border-[color:var(--rf-border)] rounded-[12px] p-4 shadow-[var(--rf-shadow-card)] min-w-0">
          <div class="text-sm text-[color:var(--rf-text-muted)]">单张均价</div>
          <div class="text-xl sm:text-2xl font-semibold text-[color:var(--rf-text)] tabular-nums mt-1 truncate">
            {{ formatEur(kpi.avgAmount) }}
          </div>
          <div class="text-xs sm:text-sm text-[color:var(--rf-text-muted)] tabular-nums mt-1 truncate">
            <button
              v-if="kpi.unclassifiedCount > 0"
              type="button"
              class="text-blue-600 hover:underline font-medium"
              @click="selectedCategory = '待分类'"
            >
              {{ kpi.unclassifiedCount }} 张待分类
            </button>
            <span v-else>已全部分类</span>
          </div>
        </div>
      </div>

      <!-- 图表双栏区 -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <!-- 左：分类支出占比环形图 -->
        <div class="lg:col-span-5 bg-white border border-[color:var(--rf-border)] rounded-[12px] p-4 shadow-[var(--rf-shadow-card)] flex flex-col gap-3 min-w-0">
          <div class="flex items-center justify-between gap-2 flex-nowrap">
            <span class="font-semibold text-base text-[color:var(--rf-text)] truncate">分类支出占比</span>
            <span class="text-xs text-[color:var(--rf-text-muted)] shrink-0">点击分类筛选</span>
          </div>

          <div v-if="categoryBreakdown.length === 0" class="py-12 text-center text-sm text-[color:var(--rf-text-muted)]">
            当前筛选条件下暂无支出数据
          </div>

          <div v-else class="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4">
            <!-- SVG Donut -->
            <div class="relative w-[168px] h-[168px] shrink-0">
              <svg viewBox="0 0 180 180" class="w-full h-full -rotate-90">
                <circle
                  cx="90"
                  cy="90"
                  r="66"
                  fill="none"
                  stroke="#f1f5f9"
                  stroke-width="22"
                />
                <circle
                  v-for="seg in donutSegments"
                  :key="seg.category"
                  cx="90"
                  cy="90"
                  r="66"
                  fill="none"
                  :stroke="seg.color"
                  stroke-width="22"
                  :stroke-dasharray="`${seg.length} ${DONUT_CIRCUMFERENCE - seg.length}`"
                  :stroke-dashoffset="-seg.offset"
                  class="cursor-pointer transition-opacity"
                  :class="
                    selectedCategory !== 'all' && selectedCategory !== seg.category
                      ? 'opacity-30'
                      : 'opacity-100 hover:opacity-85'
                  "
                  @click="toggleCategoryFilter(seg.category)"
                >
                  <title>{{ seg.category }}: {{ formatEur(seg.total) }} ({{ seg.pct.toFixed(1) }}%)</title>
                </circle>
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
                <span class="text-xs text-[color:var(--rf-text-muted)]">
                  {{ selectedCategory === 'all' ? '合计' : selectedCategory }}
                </span>
                <span class="text-sm font-semibold text-[color:var(--rf-text)] tabular-nums mt-0.5">
                  {{ formatEur(donutTotal) }}
                </span>
              </div>
            </div>

            <!-- 图例列表 -->
            <div class="flex-1 w-full min-w-0 flex flex-col gap-1 max-h-[240px] overflow-y-auto pr-1">
              <button
                v-for="item in categoryBreakdown"
                :key="item.category"
                type="button"
                class="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors"
                :class="
                  selectedCategory === item.category
                    ? 'bg-blue-50 text-blue-700 font-medium'
                    : 'hover:bg-[color:var(--rf-surface)] text-[color:var(--rf-text)]'
                "
                @click="toggleCategoryFilter(item.category)"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <span
                    class="w-2.5 h-2.5 rounded-full shrink-0"
                    :style="{ backgroundColor: item.color }"
                  />
                  <span class="text-sm truncate">{{ item.category }}</span>
                  <span class="text-xs text-[color:var(--rf-text-muted)] tabular-nums shrink-0">
                    {{ item.count }}
                  </span>
                </div>
                <div class="flex items-center gap-2 shrink-0 tabular-nums text-sm">
                  <span>{{ formatEur(item.total) }}</span>
                  <span class="text-xs text-[color:var(--rf-text-muted)] w-[42px] text-right">
                    {{ item.pct.toFixed(1) }}%
                  </span>
                </div>
              </button>
            </div>
          </div>
        </div>

        <!-- 右：月度趋势 / 供应商排行 / 月度×分类透视表 -->
        <div class="lg:col-span-7 bg-white border border-[color:var(--rf-border)] rounded-[12px] p-4 shadow-[var(--rf-shadow-card)] flex flex-col gap-3 min-w-0">
          <div class="flex items-center justify-between gap-2 flex-nowrap">
            <span class="font-semibold text-base text-[color:var(--rf-text)] truncate">
              {{
                rightChartTab === 'monthly'
                  ? '月度支出趋势'
                  : rightChartTab === 'vendors'
                    ? '供应商支出 Top 10'
                    : rightChartTab === 'pivot'
                      ? '月度 × 分类透视表'
                      : '异常巡检与周期账单'
              }}
            </span>

            <div class="inline-flex items-center p-0.5 rounded-lg bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)] shrink-0">
              <button
                type="button"
                class="px-2 sm:px-2.5 py-1 text-xs sm:text-sm rounded-md transition-colors whitespace-nowrap"
                :class="
                  rightChartTab === 'monthly'
                    ? 'bg-white text-[color:var(--rf-text)] font-medium shadow-xs'
                    : 'text-[color:var(--rf-text-muted)]'
                "
                @click="rightChartTab = 'monthly'"
              >
                月度
              </button>
              <button
                type="button"
                class="px-2 sm:px-2.5 py-1 text-xs sm:text-sm rounded-md transition-colors whitespace-nowrap"
                :class="
                  rightChartTab === 'vendors'
                    ? 'bg-white text-[color:var(--rf-text)] font-medium shadow-xs'
                    : 'text-[color:var(--rf-text-muted)]'
                "
                @click="rightChartTab = 'vendors'"
              >
                供应商
              </button>
              <button
                type="button"
                class="px-2 sm:px-2.5 py-1 text-xs sm:text-sm rounded-md transition-colors whitespace-nowrap"
                :class="
                  rightChartTab === 'pivot'
                    ? 'bg-white text-[color:var(--rf-text)] font-medium shadow-xs'
                    : 'text-[color:var(--rf-text-muted)]'
                "
                @click="rightChartTab = 'pivot'"
              >
                透视表
              </button>
              <button
                type="button"
                class="px-2 sm:px-2.5 py-1 text-xs sm:text-sm rounded-md transition-colors whitespace-nowrap tabular-nums"
                :class="
                  rightChartTab === 'audit'
                    ? 'bg-white text-[color:var(--rf-text)] font-medium shadow-xs'
                    : 'text-[color:var(--rf-text-muted)]'
                "
                @click="rightChartTab = 'audit'"
              >
                巡检<span v-if="auditTotalCount > 0" class="ml-0.5 text-blue-600">{{ auditTotalCount }}</span>
              </button>
            </div>
          </div>

          <!-- 视图 1：12 个月柱状图 -->
          <div v-if="rightChartTab === 'monthly'" class="flex-1 flex flex-col justify-end pt-2">
            <div class="grid grid-cols-12 gap-1.5 sm:gap-2 items-end h-[200px]">
              <button
                v-for="bar in monthlyBars"
                :key="bar.month"
                type="button"
                class="group flex flex-col items-center justify-end h-full min-w-0 focus:outline-none"
                :title="`${Number(bar.month)}月：${formatEur(bar.total)} (${bar.count}张)`"
                @click="toggleMonthFilter(bar.month)"
              >
                <div class="w-full flex-1 flex items-end justify-center pb-1">
                  <div
                    class="w-full max-w-[28px] rounded-t-md transition-all"
                    :class="
                      selectedMonth === bar.month
                        ? 'bg-blue-600'
                        : bar.total > 0
                          ? 'bg-slate-300 group-hover:bg-blue-400'
                          : 'bg-slate-100'
                    "
                    :style="{ height: `${Math.max(bar.heightPct, bar.total > 0 ? 4 : 2)}%` }"
                  />
                </div>
                <span
                  class="text-xs tabular-nums"
                  :class="
                    selectedMonth === bar.month
                      ? 'text-blue-600 font-semibold'
                      : 'text-[color:var(--rf-text-muted)]'
                  "
                >
                  {{ Number(bar.month) }}
                </span>
              </button>
            </div>
            <div class="flex items-center justify-between text-xs text-[color:var(--rf-text-muted)] mt-2 pt-2 border-t border-[color:var(--rf-border)]">
              <span>点击任意月份柱条可联动筛选</span>
              <span class="tabular-nums">峰值 {{ formatEur(monthlyMax) }}</span>
            </div>
          </div>

          <!-- 视图 2：供应商 Top 10 -->
          <div v-else-if="rightChartTab === 'vendors'" class="flex flex-col gap-2">
            <div class="flex items-center justify-between gap-2 px-1">
              <span class="text-xs text-[color:var(--rf-text-muted)]">点击供应商可筛选明细</span>
              <button
                type="button"
                class="text-xs sm:text-sm text-blue-600 hover:underline font-medium shrink-0"
                @click="openMergeDialog()"
              >
                合并同名供应商
              </button>
            </div>
            <div class="flex flex-col gap-2 max-h-[220px] overflow-y-auto pr-1">
              <div v-if="topVendors.length === 0" class="py-10 text-center text-sm text-[color:var(--rf-text-muted)]">
                暂无供应商数据
              </div>
              <button
                v-for="v in topVendors"
                :key="v.companyKey"
                type="button"
                class="w-full flex flex-col gap-1 px-2 py-1.5 rounded-lg hover:bg-[color:var(--rf-surface)] text-left transition-colors"
                @click="filterByVendor(v.company)"
              >
                <div class="flex items-baseline justify-between gap-2 text-sm">
                  <span class="font-medium text-[color:var(--rf-text)] truncate">
                    {{ v.company }}
                    <span class="text-xs text-[color:var(--rf-text-muted)] font-normal ml-1 tabular-nums">
                      {{ v.count }} 张
                    </span>
                  </span>
                  <span class="tabular-nums font-medium text-[color:var(--rf-text)] shrink-0">
                    {{ formatEur(v.total) }}
                  </span>
                </div>
                <div class="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    class="h-full rounded-full bg-blue-500 transition-all"
                    :style="{ width: `${v.pctOfMax}%` }"
                  />
                </div>
              </button>
            </div>
          </div>

          <!-- 视图 3：月度 × 分类透视表 -->
          <div v-else-if="rightChartTab === 'pivot'" class="overflow-x-auto max-h-[250px]">
            <div v-if="pivotData.months.length === 0" class="py-12 text-center text-sm text-[color:var(--rf-text-muted)]">
              暂无透视数据
            </div>
            <table v-else class="w-full text-sm border-collapse tabular-nums">
              <thead class="sticky top-0 bg-[color:var(--rf-surface)] z-10">
                <tr class="border-b border-[color:var(--rf-border)] text-xs text-[color:var(--rf-text-muted)]">
                  <th class="text-left py-2 px-2 font-medium whitespace-nowrap">月份</th>
                  <th
                    v-for="cat in pivotData.categories"
                    :key="cat"
                    class="text-right py-2 px-2 font-medium whitespace-nowrap"
                  >
                    {{ cat }}
                  </th>
                  <th class="text-right py-2 px-2 font-semibold text-[color:var(--rf-text)] whitespace-nowrap">
                    合计
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in pivotData.rows"
                  :key="row.ym"
                  class="border-b border-[color:var(--rf-border)] last:border-b-0 hover:bg-[color:var(--rf-surface)]"
                >
                  <td class="py-2 px-2 font-medium whitespace-nowrap text-[color:var(--rf-text)]">
                    {{ row.ym }}
                  </td>
                  <td
                    v-for="cat in pivotData.categories"
                    :key="cat"
                    class="py-2 px-2 text-right whitespace-nowrap"
                  >
                    <button
                      v-if="(row.byCat[cat] || 0) !== 0"
                      type="button"
                      class="hover:text-blue-600 hover:underline"
                      @click="applyPivotCell(row.ym, cat)"
                    >
                      {{ formatEur(row.byCat[cat]) }}
                    </button>
                    <span v-else class="text-slate-300">—</span>
                  </td>
                  <td class="py-2 px-2 text-right font-semibold whitespace-nowrap text-[color:var(--rf-text)]">
                    {{ formatEur(row.total) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- 视图 4：异常巡检与周期性账单追踪 -->
          <div v-else class="flex flex-col gap-3 max-h-[250px] overflow-y-auto pr-1">
            <div
              v-if="auditTotalCount === 0"
              class="py-12 text-center text-sm text-[color:var(--rf-text-muted)]"
            >
              当前筛选范围内未发现重复发票、金额异常或漏收账单
            </div>

            <template v-else>
              <!-- 周期性月度账单缺失 -->
              <div v-if="auditSummary.missingRecurring.length > 0" class="flex flex-col gap-1.5">
                <div class="flex items-center justify-between text-xs text-[color:var(--rf-text-muted)] px-1">
                  <span>{{ auditSummary.targetMonth }} 尚未入账的高频月度供应商</span>
                  <span class="tabular-nums">{{ auditSummary.missingRecurring.length }} 家</span>
                </div>
                <button
                  v-for="item in auditSummary.missingRecurring"
                  :key="item.companyKey"
                  type="button"
                  class="w-full px-2.5 py-2 rounded-lg border border-[color:var(--rf-border)] hover:bg-[color:var(--rf-surface)] text-left flex items-baseline justify-between gap-2 transition-colors"
                  @click="filterByVendor(item.company)"
                >
                  <div class="min-w-0">
                    <div class="text-sm font-medium text-[color:var(--rf-text)] truncate">
                      {{ item.company }}
                    </div>
                    <div class="text-xs text-[color:var(--rf-text-muted)] tabular-nums truncate">
                      {{ item.category }} · 近6月出现 {{ item.activeMonthsInWindow }} 次 · 上次 {{ item.lastSeenMonth }}
                    </div>
                  </div>
                  <span class="text-xs sm:text-sm tabular-nums text-[color:var(--rf-text-muted)] shrink-0">
                    均 {{ formatEur(item.expectedAvg) }}
                  </span>
                </button>
              </div>

              <!-- 重复发票与金额飙升 -->
              <div v-if="auditSummary.anomalies.length > 0" class="flex flex-col gap-1.5">
                <div class="flex items-center justify-between text-xs text-[color:var(--rf-text-muted)] px-1">
                  <span>疑似重复或金额偏高单据（点击核对原件）</span>
                  <span class="tabular-nums">{{ auditSummary.anomalies.length }} 条</span>
                </div>
                <button
                  v-for="a in auditSummary.anomalies"
                  :key="a.id"
                  type="button"
                  class="w-full px-2.5 py-2 rounded-lg border border-[color:var(--rf-border)] hover:bg-blue-50/40 text-left flex items-baseline justify-between gap-2 transition-colors"
                  @click="openInvoiceDrawer(a.record)"
                >
                  <div class="min-w-0">
                    <div class="text-sm font-medium text-[color:var(--rf-text)] truncate">
                      {{ a.title }}
                    </div>
                    <div class="text-xs text-[color:var(--rf-text-muted)] truncate">
                      {{ a.detail }}
                    </div>
                  </div>
                  <span class="text-xs tabular-nums text-[color:var(--rf-text-muted)] shrink-0">
                    {{ a.record.invoiceDate || a.record.archiveMonth }}
                  </span>
                </button>
              </div>
            </template>
          </div>
        </div>
      </div>

      <!-- 筛选后发票明细列表 -->
      <div class="bg-white border border-[color:var(--rf-border)] rounded-[12px] shadow-[var(--rf-shadow-card)] overflow-hidden">
        <div class="px-4 py-3 border-b border-[color:var(--rf-border)] flex items-center justify-between gap-2 flex-nowrap">
          <div class="flex items-center gap-2 min-w-0">
            <span class="font-semibold text-base text-[color:var(--rf-text)] truncate">发票明细</span>
            <span class="text-xs px-2 py-0.5 rounded-full bg-[color:var(--rf-surface)] text-[color:var(--rf-text-muted)] font-medium tabular-nums shrink-0 whitespace-nowrap">
              {{ filteredRecords.length }} 张
            </span>
          </div>

          <div class="flex items-center gap-3 shrink-0 flex-nowrap">
            <label class="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
              <el-switch v-model="batchMode" size="small" />
              <span class="text-sm text-[color:var(--rf-text)]">批量分类</span>
            </label>
            <el-button
              size="small"
              class="!ml-0"
              @click="toggleSortMode"
            >
              {{ sortMode === 'date_desc' ? '按日期↓' : '按金额↓' }}
            </el-button>
          </div>
        </div>

        <!-- 批量分类操作栏（开启开关后显示） -->
        <div
          v-if="batchMode"
          class="px-4 py-2.5 bg-[color:var(--rf-surface)] border-b border-[color:var(--rf-border)] flex flex-wrap items-center justify-between gap-2.5"
        >
          <div class="flex items-center gap-3 flex-wrap">
            <el-checkbox
              :model-value="isAllVisibleSelected"
              :indeterminate="isSomeVisibleSelected"
              @change="toggleSelectAllVisible"
            >
              <span class="text-sm text-[color:var(--rf-text)] tabular-nums">
                已选 {{ selectedBatchIds.size }} / {{ visibleRecords.length }} 张
              </span>
            </el-checkbox>
            <button
              v-if="selectedBatchIds.size > 0"
              type="button"
              class="text-xs text-[color:var(--rf-text-muted)] hover:text-[color:var(--rf-text)]"
              @click="clearBatchSelection"
            >
              清空
            </button>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <el-select
              v-model="batchTargetCategory"
              size="default"
              placeholder="选择目标分类"
              class="!w-[144px]"
            >
              <el-option
                v-for="cat in categoryList"
                :key="cat"
                :label="cat"
                :value="cat"
              />
            </el-select>
            <el-checkbox v-model="batchSyncSameVendor">
              <span class="text-sm text-[color:var(--rf-text)]">同步同供应商</span>
            </el-checkbox>
            <el-button
              type="primary"
              size="default"
              class="!ml-0"
              :loading="savingBatch"
              :disabled="selectedBatchIds.size === 0 || !batchTargetCategory"
              @click="applyBatchCategory"
            >
              应用分类
            </el-button>
          </div>
        </div>

        <div v-if="filteredRecords.length === 0" class="py-12 text-center text-sm text-[color:var(--rf-text-muted)]">
          当前筛选条件下没有匹配的发票
        </div>

        <!-- PC 端明细表 -->
        <div v-else-if="!isMobile" class="overflow-x-auto">
          <table class="w-full text-sm border-collapse">
            <thead>
              <tr class="bg-[color:var(--rf-surface)] border-b border-[color:var(--rf-border)] text-xs text-[color:var(--rf-text-muted)]">
                <th v-if="batchMode" class="py-2.5 pl-4 pr-1 w-[40px]">
                  <el-checkbox
                    :model-value="isAllVisibleSelected"
                    :indeterminate="isSomeVisibleSelected"
                    @change="toggleSelectAllVisible"
                  />
                </th>
                <th class="text-left py-2.5 px-4 font-medium whitespace-nowrap w-[112px]">日期</th>
                <th class="text-left py-2.5 px-3 font-medium whitespace-nowrap w-[190px]">供应商</th>
                <th class="text-left py-2.5 px-3 font-medium whitespace-nowrap w-[124px]">分类</th>
                <th class="text-left py-2.5 px-3 font-medium">用途 / 文件</th>
                <th class="text-right py-2.5 px-3 font-medium whitespace-nowrap w-[96px]">TVA</th>
                <th class="text-right py-2.5 px-4 font-medium whitespace-nowrap w-[118px]">金额</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in visibleRecords"
                :key="row.id"
                class="border-b border-[color:var(--rf-border)] last:border-b-0 hover:bg-blue-50/40 cursor-pointer transition-colors"
                :class="
                  (batchMode && selectedBatchIds.has(row.id)) || (!batchMode && activeRecord?.id === row.id)
                    ? 'bg-blue-50/60'
                    : ''
                "
                @click="onRowClick(row)"
              >
                <td v-if="batchMode" class="py-2.5 pl-4 pr-1" @click.stop>
                  <el-checkbox
                    :model-value="selectedBatchIds.has(row.id)"
                    @change="toggleBatchRow(row.id)"
                  />
                </td>
                <td class="py-2.5 px-4 tabular-nums whitespace-nowrap text-[color:var(--rf-text-muted)]">
                  {{ row.invoiceDate || row.archiveMonth || '—' }}
                </td>
                <td class="py-2.5 px-3 font-medium text-[color:var(--rf-text)] max-w-[200px] truncate" :title="row.company">
                  {{ row.company || '未识别供应商' }}
                </td>
                <td class="py-2.5 px-3 whitespace-nowrap">
                  <span
                    class="inline-block px-2 py-0.5 rounded-md text-xs font-medium"
                    :class="
                      row.category === '待分类'
                        ? 'bg-slate-100 text-slate-600'
                        : 'bg-blue-50 text-blue-700'
                    "
                  >
                    {{ row.category }}
                  </span>
                </td>
                <td class="py-2.5 px-3 max-w-[340px]">
                  <div class="flex items-center gap-2 min-w-0">
                    <div class="min-w-0 flex-1">
                      <div class="truncate text-[color:var(--rf-text)]" :title="row.purposeShort || row.filename">
                        {{ row.purposeShort || row.filename }}
                      </div>
                      <div v-if="row.invoiceNo" class="text-xs text-[color:var(--rf-text-muted)] tabular-nums truncate">
                        [{{ row.invoiceNo }}] · {{ row.folder }}
                      </div>
                    </div>
                    <button
                      v-if="batchMode"
                      type="button"
                      class="text-xs text-blue-600 hover:underline shrink-0"
                      @click.stop="openInvoiceDrawer(row)"
                    >
                      原件
                    </button>
                  </div>
                </td>
                <td class="py-2.5 px-3 text-right tabular-nums whitespace-nowrap text-[color:var(--rf-text-muted)]">
                  {{ row.tva != null ? formatEur(row.tva) : '—' }}
                </td>
                <td
                  class="py-2.5 px-4 text-right tabular-nums whitespace-nowrap font-semibold"
                  :class="(row.amount ?? 0) < 0 ? 'text-blue-600' : 'text-[color:var(--rf-text)]'"
                >
                  {{ formatEur(row.amount, false) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 移动端紧凑卡片列表（严禁横向溢出） -->
        <div v-else class="divide-y divide-[color:var(--rf-border)]">
          <div
            v-for="row in visibleRecords"
            :key="row.id"
            role="button"
            tabindex="0"
            class="w-full px-3.5 py-3 text-left flex items-start gap-2.5 active:bg-slate-50 transition-colors min-w-0 cursor-pointer"
            :class="
              (batchMode && selectedBatchIds.has(row.id)) || (!batchMode && activeRecord?.id === row.id)
                ? 'bg-blue-50/60'
                : ''
            "
            @click="onRowClick(row)"
          >
            <div v-if="batchMode" class="pt-0.5 shrink-0" @click.stop>
              <el-checkbox
                :model-value="selectedBatchIds.has(row.id)"
                @change="toggleBatchRow(row.id)"
              />
            </div>
            <div class="flex-1 min-w-0 flex flex-col gap-1">
              <div class="flex items-baseline justify-between gap-2 min-w-0">
                <span class="font-semibold text-[15px] text-[color:var(--rf-text)] truncate">
                  {{ row.company || row.filename }}
                </span>
                <span
                  class="font-semibold text-[15px] tabular-nums shrink-0"
                  :class="(row.amount ?? 0) < 0 ? 'text-blue-600' : 'text-[color:var(--rf-text)]'"
                >
                  {{ formatEur(row.amount, false) }}
                </span>
              </div>
              <div class="flex items-center justify-between gap-2 text-xs text-[color:var(--rf-text-muted)] min-w-0">
                <span class="truncate">{{ row.purposeShort || row.folder }}</span>
                <span class="tabular-nums shrink-0">{{ row.invoiceDate || row.archiveMonth }}</span>
              </div>
              <div class="flex items-center justify-between gap-2 mt-0.5">
                <span
                  class="inline-block px-2 py-0.5 rounded text-xs font-medium"
                  :class="
                    row.category === '待分类'
                      ? 'bg-slate-100 text-slate-600'
                      : 'bg-blue-50 text-blue-700'
                  "
                >
                  {{ row.category }}
                </span>
                <div class="flex items-center gap-2 shrink-0">
                  <span v-if="row.tva != null" class="text-xs text-[color:var(--rf-text-muted)] tabular-nums">
                    TVA {{ formatEur(row.tva) }}
                  </span>
                  <button
                    v-if="batchMode"
                    type="button"
                    class="text-xs text-blue-600 font-medium"
                    @click.stop="openInvoiceDrawer(row)"
                  >
                    原件
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 分批加载更多 -->
        <div
          v-if="visibleLimit < filteredRecords.length"
          class="p-3 border-t border-[color:var(--rf-border)] flex justify-center bg-[color:var(--rf-surface)]"
        >
          <el-button size="default" @click="visibleLimit += 50">
            加载更多（剩余 {{ filteredRecords.length - visibleLimit }} 张）
          </el-button>
        </div>
      </div>
    </template>

    <!-- 发票详情预览 + 在线改分类抽屉 -->
    <el-drawer
      v-model="drawerVisible"
      direction="rtl"
      :size="isMobile ? '100%' : 'min(92vw, 880px)'"
      :with-header="true"
      :lock-scroll="false"
      append-to-body
      destroy-on-close
    >
      <template #header>
        <div class="min-w-0 pr-2">
          <div class="text-base font-semibold text-[color:var(--rf-text)] truncate">
            {{ activeRecord?.company || activeRecord?.filename || '发票详情' }}
          </div>
          <div v-if="activeRecord" class="text-xs text-[color:var(--rf-text-muted)] truncate mt-0.5">
            {{ activeRecord.path }}
          </div>
        </div>
      </template>

      <div v-if="activeRecord" class="flex flex-col h-full gap-4 -mt-2 min-w-0">
        <!-- 键值信息与快速改分类（Grid + items-baseline） -->
        <div class="bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)] rounded-[12px] p-3.5 flex flex-col gap-3 shrink-0">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <div class="grid grid-cols-[72px_1fr] items-baseline gap-2 min-w-0">
              <span class="text-[color:var(--rf-text-muted)]">开票日期</span>
              <span class="tabular-nums text-[color:var(--rf-text)]">{{ activeRecord.invoiceDate || '—' }}</span>
            </div>
            <div class="grid grid-cols-[72px_1fr] items-baseline gap-2 min-w-0">
              <span class="text-[color:var(--rf-text-muted)]">归档月份</span>
              <span class="tabular-nums text-[color:var(--rf-text)]">{{ activeRecord.archiveMonth || '—' }}</span>
            </div>
            <div class="grid grid-cols-[72px_1fr] items-baseline gap-2 min-w-0">
              <span class="text-[color:var(--rf-text-muted)]">金额 TTC</span>
              <span class="tabular-nums font-semibold text-[color:var(--rf-text)]">
                {{ formatEur(activeRecord.amount, false) }}
                <span v-if="activeRecord.tva != null" class="font-normal text-xs text-[color:var(--rf-text-muted)] ml-1.5">
                  (TVA {{ formatEur(activeRecord.tva) }})
                </span>
              </span>
            </div>
            <div class="grid grid-cols-[72px_1fr] items-baseline gap-2 min-w-0">
              <span class="text-[color:var(--rf-text-muted)]">发票编号</span>
              <span class="tabular-nums text-[color:var(--rf-text)] truncate">{{ activeRecord.invoiceNo || '—' }}</span>
            </div>
          </div>

          <div class="pt-2.5 border-t border-[color:var(--rf-border)] flex flex-col gap-2.5">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm text-[color:var(--rf-text-muted)] w-[72px] shrink-0">供应商</span>
              <el-select
                v-model="editCompany"
                filterable
                allow-create
                default-first-option
                clearable
                placeholder="选择已有供应商或输入名称"
                class="flex-1 min-w-[160px]"
                size="default"
              >
                <el-option
                  v-for="v in allVendorOptions"
                  :key="v.companyKey"
                  :label="`${v.company} (${v.count} 张)`"
                  :value="v.company"
                />
              </el-select>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm text-[color:var(--rf-text-muted)] w-[72px] shrink-0">所属大类</span>
              <el-select v-model="editCategory" class="flex-1 min-w-[160px]" size="default">
                <el-option
                  v-for="cat in categoryList"
                  :key="cat"
                  :label="cat"
                  :value="cat"
                />
              </el-select>
              <el-button
                type="primary"
                size="default"
                :loading="savingDb"
                @click="saveCategoryEdit"
              >
                保存
              </el-button>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm text-[color:var(--rf-text-muted)] w-[72px] shrink-0">备注</span>
              <el-input
                v-model="editNote"
                size="default"
                placeholder="可选备注..."
                class="flex-1 min-w-[160px]"
              />
            </div>

            <div v-if="activeRecord.companyKey" class="pl-0 sm:pl-[80px] flex flex-wrap items-center justify-between gap-2">
              <el-checkbox v-model="applyToSameVendor">
                <span class="text-sm text-[color:var(--rf-text)]">
                  同步应用到「{{ activeRecord.company }}」全部 {{ sameVendorCount }} 张发票并记住规则
                </span>
              </el-checkbox>
              <button
                type="button"
                class="text-sm text-blue-600 hover:underline font-medium shrink-0"
                @click="openMergeDialog(activeRecord.company)"
              >
                合并同名供应商
              </button>
            </div>
          </div>
        </div>

        <!-- PDF 原件预览区 -->
        <div class="flex-1 min-h-[420px] flex flex-col border border-[color:var(--rf-border)] rounded-[12px] overflow-hidden bg-slate-100">
          <div class="px-3 py-2 bg-white border-b border-[color:var(--rf-border)] flex items-center justify-between gap-2 shrink-0">
            <span class="text-sm font-medium text-[color:var(--rf-text)] truncate">
              {{ activeRecord.filename }}
            </span>
            <div class="flex items-center gap-1.5 shrink-0">
              <el-button size="small" class="!ml-0" :disabled="!drawerPdfUrl" @click="openDrawerExternal">
                新窗口
              </el-button>
              <el-button size="small" class="!ml-0" :loading="downloadingDrawer" @click="downloadDrawerFile">
                下载
              </el-button>
            </div>
          </div>

          <div class="flex-1 min-h-0 relative">
            <div v-if="loadingDrawerPdf" class="h-full flex flex-col items-center justify-center gap-2 text-[color:var(--rf-text-muted)]">
              <div class="w-7 h-7 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
              <div class="text-sm">正在加载发票原件...</div>
            </div>

            <div v-else-if="drawerPdfError" class="h-full flex flex-col items-center justify-center p-6 text-center gap-3">
              <div class="text-sm text-red-600">{{ drawerPdfError }}</div>
              <el-button size="small" @click="loadDrawerPdf(activeRecord)">重试</el-button>
            </div>

            <template v-else-if="drawerPdfUrl">
              <iframe
                v-if="!isMobile"
                :src="drawerPdfUrl"
                class="w-full h-full border-0 bg-white"
                title="发票 PDF 预览"
              />
              <PdfCanvasViewer
                v-else
                :url="drawerPdfUrl"
                @open-external="openDrawerExternal"
              />
            </template>
          </div>
        </div>
      </div>
    </el-drawer>

    <!-- 合并同名供应商弹窗 -->
    <el-dialog
      v-model="mergeDialogVisible"
      title="合并同名供应商"
      :width="isMobile ? '94%' : '580px'"
      :lock-scroll="false"
      append-to-body
    >
      <div class="flex flex-col gap-4">
        <!-- AI 智能识别合并建议 -->
        <div class="rounded-[10px] bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)] p-3 flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2 flex-nowrap">
            <span class="text-sm font-medium text-[color:var(--rf-text)] truncate">AI 同名识别建议</span>
            <div class="flex items-center gap-1.5 shrink-0">
              <el-button
                v-if="aiSuggestions.length > 1"
                size="small"
                class="!ml-0"
                :loading="savingMerge"
                @click="acceptAllAiSuggestions"
              >
                全部采纳 ({{ aiSuggestions.length }})
              </el-button>
              <el-button
                size="small"
                class="!ml-0"
                :loading="loadingAiSuggestions"
                :disabled="allVendorOptions.length < 2"
                @click="runAiVendorSuggestions"
              >
                {{ aiSuggestions.length > 0 ? '重新识别' : 'AI 识别建议' }}
              </el-button>
            </div>
          </div>

          <div v-if="aiSuggestionError" class="text-xs text-red-600">
            {{ aiSuggestionError }}
          </div>

          <div
            v-else-if="aiSuggestionsChecked && aiSuggestions.length === 0 && !loadingAiSuggestions"
            class="text-xs text-[color:var(--rf-text-muted)]"
          >
            未发现需要合并的同名供应商。
          </div>

          <div v-else-if="aiSuggestions.length > 0" class="max-h-[210px] overflow-y-auto flex flex-col gap-2 pr-1">
            <div
              v-for="s in aiSuggestions"
              :key="s.id"
              class="p-2.5 rounded-lg bg-white border border-[color:var(--rf-border)] flex flex-col gap-1.5"
            >
              <div class="flex items-baseline justify-between gap-2">
                <div class="min-w-0">
                  <span class="text-sm font-semibold text-[color:var(--rf-text)]">{{ s.canonical }}</span>
                  <span class="text-xs text-[color:var(--rf-text-muted)] ml-2">{{ s.reason }}</span>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    class="text-xs text-[color:var(--rf-text-muted)] hover:text-[color:var(--rf-text)]"
                    :disabled="savingMerge"
                    @click="dismissAiSuggestion(s.id)"
                  >
                    忽略
                  </button>
                  <button
                    type="button"
                    class="text-xs font-medium text-blue-600 hover:underline"
                    :disabled="savingMerge"
                    @click="acceptAiSuggestion(s)"
                  >
                    采纳合并
                  </button>
                </div>
              </div>
              <div class="flex flex-wrap gap-1">
                <span
                  v-for="name in s.aliasNames"
                  :key="name"
                  class="inline-block px-2 py-0.5 rounded bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)] text-xs text-[color:var(--rf-text-muted)]"
                >
                  {{ name }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-3">
          <div class="grid grid-cols-1 sm:grid-cols-[88px_1fr] items-baseline gap-2">
            <span class="text-sm text-[color:var(--rf-text-muted)]">标准名称</span>
            <el-select
              v-model="mergeCanonical"
              filterable
              allow-create
              default-first-option
              clearable
              placeholder="选择已有名称或输入新标准名"
              class="w-full"
            >
              <el-option
                v-for="v in allVendorOptions"
                :key="v.companyKey"
                :label="`${v.company} (${v.count} 张)`"
                :value="v.company"
              />
            </el-select>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-[88px_1fr] items-baseline gap-2">
            <span class="text-sm text-[color:var(--rf-text-muted)]">待合并别名</span>
            <el-select
              v-model="mergeAliases"
              multiple
              filterable
              collapse-tags
              collapse-tags-tooltip
              placeholder="选择一个或多个要归并的供应商别名"
              class="w-full"
            >
              <el-option
                v-for="v in allVendorOptions"
                :key="v.companyKey"
                :label="`${v.company} (${v.count} 张)`"
                :value="v.companyKey"
              />
            </el-select>
          </div>

          <div class="flex justify-end pt-1">
            <el-button
              type="primary"
              :loading="savingMerge"
              :disabled="!mergeCanonical.trim() || mergeAliases.length === 0"
              @click="submitVendorMerge"
            >
              合并并记住规则
            </el-button>
          </div>
        </div>

        <div class="border-t border-[color:var(--rf-border)] pt-3 flex flex-col gap-2">
          <div class="flex items-center justify-between text-xs text-[color:var(--rf-text-muted)]">
            <span>已沉淀的合并规则（自动持久化至云端与 iCloud）</span>
            <span class="tabular-nums">{{ vendorAliasEntries.length }} 条</span>
          </div>

          <div
            v-if="vendorAliasEntries.length === 0"
            class="py-4 text-center text-sm text-[color:var(--rf-text-muted)]"
          >
            暂无合并规则
          </div>

          <div v-else class="max-h-[210px] overflow-y-auto flex flex-col gap-1.5 pr-1">
            <div
              v-for="item in vendorAliasEntries"
              :key="item.aliasKey"
              class="px-3 py-2 rounded-lg bg-[color:var(--rf-surface)] border border-[color:var(--rf-border)] flex items-baseline justify-between gap-2 text-sm"
            >
              <div class="min-w-0 truncate">
                <span class="text-[color:var(--rf-text-muted)]">{{ item.aliasKey }}</span>
                <span class="mx-1.5 text-slate-400">→</span>
                <span class="font-medium text-[color:var(--rf-text)]">{{ item.canonical }}</span>
              </div>
              <button
                type="button"
                class="text-xs text-[color:var(--rf-text-muted)] hover:text-red-600 shrink-0"
                :disabled="savingMerge"
                @click="removeAliasRule(item.aliasKey)"
              >
                移除
              </button>
            </div>
          </div>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { DashboardApiError, fetchInvoiceFileUrl } from '../lib/dashboard'
import {
  INVOICE_CATEGORIES,
  applyVendorMergeInDb,
  fetchInvoiceDb,
  formatEur,
  getRecordMonth,
  getRecordYear,
  isSpendDocType,
  normalizeCompanyKey,
  resolveVendorAlias,
  saveInvoiceDb,
  type DateBasis,
  type InvoiceDbFile,
  type InvoiceDbRecord
} from '../lib/invoiceDb'
import { suggestVendorMergesByGemini, type VendorMergeSuggestion } from '../lib/gemini'
import { getApiKeys, getModelId } from '../lib/storage'
import {
  exportAnalyticsExcel,
  runInvoiceAudit
} from '../lib/invoiceAnalytics'
import PdfCanvasViewer from './PdfCanvasViewer.vue'

const props = defineProps<{
  password: string
  isMobile: boolean
  active: boolean
}>()

const emit = defineEmits<{
  (e: 'auth-expired'): void
}>()

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']
const DONUT_RADIUS = 66
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS
const MONOCHROME_BLUE_PALETTE = [
  '#2563eb',
  '#60a5fa',
  '#93c5fd',
  '#334155',
  '#475569',
  '#64748b',
  '#94a3b8',
  '#cbd5e1',
  '#1e3a8a',
  '#bfdbfe',
  '#e2e8f0'
]

const db = ref<InvoiceDbFile | null>(null)
const loadingDb = ref(false)
const dbMissing = ref(false)
const dbError = ref('')
const hasLoadedOnce = ref(false)

// 筛选状态
const selectedYear = ref<string>('all')
const selectedMonth = ref<string>('all')
const selectedCategory = ref<string>('all')
const onlyMissingVendor = ref(false)
const searchQuery = ref('')
const dateBasis = ref<DateBasis>('invoice')
const rightChartTab = ref<'monthly' | 'vendors' | 'pivot' | 'audit'>('monthly')
const sortMode = ref<'date_desc' | 'amount_desc'>('date_desc')
const visibleLimit = ref(50)

// 批量分类模式状态
const batchMode = ref(false)
const selectedBatchIds = ref<Set<string>>(new Set())
const batchTargetCategory = ref('')
const batchSyncSameVendor = ref(true)
const savingBatch = ref(false)

// 抽屉与改分类状态
const drawerVisible = ref(false)
const activeRecord = ref<InvoiceDbRecord | null>(null)
const editCompany = ref('')
const editCategory = ref('待分类')
const editNote = ref('')
const applyToSameVendor = ref(true)
const savingDb = ref(false)

const drawerPdfUrl = ref('')
const loadingDrawerPdf = ref(false)
const drawerPdfError = ref('')
const downloadingDrawer = ref(false)

// 合并同名供应商弹窗状态
const mergeDialogVisible = ref(false)
const mergeCanonical = ref('')
const mergeAliases = ref<string[]>([])
const savingMerge = ref(false)

// AI 合并建议状态
const loadingAiSuggestions = ref(false)
const aiSuggestions = ref<VendorMergeSuggestion[]>([])
const aiSuggestionsChecked = ref(false)
const aiSuggestionError = ref('')

const categoryList = computed(() => {
  const fromDb = db.value?.categories?.length ? db.value.categories : [...INVOICE_CATEGORIES]
  return fromDb.includes('待分类') ? fromDb : [...fromDb, '待分类']
})

/** 仅计入支出的单据（规范命名发票 + Avoir 冲销单） */
const spendRecords = computed(() => {
  if (!db.value) return []
  return db.value.records.filter(r => isSpendDocType(r.docType))
})

const availableYears = computed(() => {
  const set = new Set<string>()
  for (const r of spendRecords.value) {
    const y = getRecordYear(r, dateBasis.value)
    if (y) set.add(y)
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a))
})

/** 年份 + 搜索筛选后的记录（用于计算月度柱状图与待分类快捷计数，不受月份/分类二次遮挡） */
const yearScopedRecords = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return spendRecords.value.filter(r => {
    if (selectedYear.value !== 'all' && getRecordYear(r, dateBasis.value) !== selectedYear.value) {
      return false
    }
    if (q) {
      const hay = `${r.company} ${r.purposeShort} ${r.purposeFull} ${r.invoiceNo} ${r.filename} ${r.note}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const unclassifiedInScopeCount = computed(() => {
  return yearScopedRecords.value.filter(r => r.category === '待分类').length
})

const missingVendorInScopeCount = computed(() => {
  return yearScopedRecords.value.filter(r => !r.company?.trim()).length
})

/** 全条件筛选后的明细记录 */
const filteredRecords = computed(() => {
  const list = yearScopedRecords.value.filter(r => {
    if (selectedMonth.value !== 'all') {
      const ym = getRecordMonth(r, dateBasis.value)
      if (!ym || ym.slice(5, 7) !== selectedMonth.value) return false
    }
    if (selectedCategory.value !== 'all' && r.category !== selectedCategory.value) {
      return false
    }
    if (onlyMissingVendor.value && r.company?.trim()) {
      return false
    }
    return true
  })

  return [...list].sort((a, b) => {
    if (sortMode.value === 'amount_desc') {
      return (b.amount ?? 0) - (a.amount ?? 0)
    }
    const da = (dateBasis.value === 'invoice' ? a.invoiceDate : a.archiveMonth) || a.archiveMonth || ''
    const dbDate = (dateBasis.value === 'invoice' ? b.invoiceDate : b.archiveMonth) || b.archiveMonth || ''
    return dbDate.localeCompare(da)
  })
})

const visibleRecords = computed(() => filteredRecords.value.slice(0, visibleLimit.value))

const isAllVisibleSelected = computed(() => {
  return (
    visibleRecords.value.length > 0 &&
    visibleRecords.value.every(r => selectedBatchIds.value.has(r.id))
  )
})

const isSomeVisibleSelected = computed(() => {
  const count = visibleRecords.value.filter(r => selectedBatchIds.value.has(r.id)).length
  return count > 0 && count < visibleRecords.value.length
})

const hasActiveFilters = computed(() => {
  return (
    selectedMonth.value !== 'all' ||
    selectedCategory.value !== 'all' ||
    onlyMissingVendor.value ||
    Boolean(searchQuery.value.trim())
  )
})

const kpi = computed(() => {
  let totalTtc = 0
  let totalTva = 0
  let ttcWithTva = 0
  let avoirCount = 0
  let unclassifiedCount = 0
  const vendors = new Set<string>()

  for (const r of filteredRecords.value) {
    const amt = r.amount ?? 0
    totalTtc += amt
    if (r.tva != null) {
      totalTva += r.tva
      ttcWithTva += amt
    }
    if (r.docType === 'avoir' || amt < 0) avoirCount++
    if (r.category === '待分类') unclassifiedCount++
    if (r.companyKey) vendors.add(r.companyKey)
  }

  const totalHt = totalTtc - totalTva
  const count = filteredRecords.value.length
  const avgAmount = count > 0 ? totalTtc / count : 0
  const avgTvaRate = ttcWithTva > totalTva && ttcWithTva > 0
    ? (totalTva / (ttcWithTva - totalTva)) * 100
    : 0

  return {
    totalTtc,
    totalTva,
    totalHt,
    tvaCoverage: ttcWithTva,
    avgTvaRate,
    count,
    avoirCount,
    unclassifiedCount,
    vendorCount: vendors.size,
    avgAmount
  }
})

/** 分类汇总（受年份+月份+搜索影响，不受当前选中分类隐藏，便于点击切换） */
const categoryBreakdown = computed(() => {
  const map = new Map<string, { total: number; count: number }>()
  for (const r of yearScopedRecords.value) {
    if (selectedMonth.value !== 'all') {
      const ym = getRecordMonth(r, dateBasis.value)
      if (!ym || ym.slice(5, 7) !== selectedMonth.value) continue
    }
    const cat = r.category || '待分类'
    const cur = map.get(cat) || { total: 0, count: 0 }
    cur.total += r.amount ?? 0
    cur.count += 1
    map.set(cat, cur)
  }

  const entries = Array.from(map.entries())
    .map(([category, v]) => ({ category, total: v.total, count: v.count }))
    .sort((a, b) => b.total - a.total)

  const sumPositive = entries.reduce((acc, e) => acc + Math.max(0, e.total), 0)
  return entries.map((e, idx) => ({
    ...e,
    pct: sumPositive > 0 ? (Math.max(0, e.total) / sumPositive) * 100 : 0,
    color: MONOCHROME_BLUE_PALETTE[idx % MONOCHROME_BLUE_PALETTE.length]
  }))
})

const donutTotal = computed(() => {
  if (selectedCategory.value !== 'all') {
    const found = categoryBreakdown.value.find(c => c.category === selectedCategory.value)
    return found?.total ?? 0
  }
  return categoryBreakdown.value.reduce((acc, c) => acc + c.total, 0)
})

const donutSegments = computed(() => {
  let offset = 0
  return categoryBreakdown.value
    .filter(c => c.pct > 0)
    .map(c => {
      const length = (c.pct / 100) * DONUT_CIRCUMFERENCE
      const seg = { ...c, length, offset }
      offset += length
      return seg
    })
})

/** 月度趋势（受年份+分类+搜索影响，不受月份筛选隐藏） */
const monthlyBars = computed(() => {
  const sums = new Map<string, { total: number; count: number }>()
  for (const m of MONTHS) sums.set(m, { total: 0, count: 0 })

  for (const r of yearScopedRecords.value) {
    if (selectedCategory.value !== 'all' && r.category !== selectedCategory.value) continue
    const ym = getRecordMonth(r, dateBasis.value)
    const mm = ym.slice(5, 7)
    const bucket = sums.get(mm)
    if (bucket) {
      bucket.total += r.amount ?? 0
      bucket.count += 1
    }
  }

  const arr = MONTHS.map(m => ({ month: m, ...sums.get(m)! }))
  const max = arr.reduce((acc, b) => Math.max(acc, b.total), 0)
  return arr.map(b => ({
    ...b,
    heightPct: max > 0 ? (Math.max(0, b.total) / max) * 100 : 0
  }))
})

const monthlyMax = computed(() =>
  monthlyBars.value.reduce((acc, b) => Math.max(acc, b.total), 0)
)

/** Top 10 供应商 */
const topVendors = computed(() => {
  const map = new Map<string, { company: string; total: number; count: number }>()
  for (const r of filteredRecords.value) {
    const key = r.companyKey || r.company || '未识别'
    const cur = map.get(key) || { company: r.company || '未识别', total: 0, count: 0 }
    cur.total += r.amount ?? 0
    cur.count += 1
    map.set(key, cur)
  }

  const sorted = Array.from(map.entries())
    .map(([companyKey, v]) => ({ companyKey, ...v }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10)

  const max = sorted[0]?.total || 1
  return sorted.map(v => ({
    ...v,
    pctOfMax: max > 0 ? Math.max(4, (Math.max(0, v.total) / max) * 100) : 0
  }))
})

/** 月度 × 分类透视表 */
const pivotData = computed(() => {
  const catTotals = new Map<string, number>()
  const byYm = new Map<string, Record<string, number>>()

  for (const r of filteredRecords.value) {
    const ym = getRecordMonth(r, dateBasis.value) || '未知'
    const cat = r.category || '待分类'
    const amt = r.amount ?? 0
    catTotals.set(cat, (catTotals.get(cat) || 0) + amt)
    if (!byYm.has(ym)) byYm.set(ym, {})
    const row = byYm.get(ym)!
    row[cat] = (row[cat] || 0) + amt
  }

  const categories = Array.from(catTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([c]) => c)

  const months = Array.from(byYm.keys()).sort((a, b) => b.localeCompare(a))
  const rows = months.map(ym => {
    const byCat = byYm.get(ym)!
    const total = Object.values(byCat).reduce((acc, n) => acc + n, 0)
    return { ym, byCat, total }
  })

  return { categories, months, rows }
})

const auditSummary = computed(() =>
  runInvoiceAudit(
    db.value?.records || [],
    filteredRecords.value,
    dateBasis.value,
    selectedYear.value,
    selectedMonth.value
  )
)

const auditTotalCount = computed(
  () => auditSummary.value.anomalies.length + auditSummary.value.missingRecurring.length
)

const sameVendorCount = computed(() => {
  if (!db.value || !activeRecord.value?.companyKey) return 0
  return db.value.records.filter(r => r.companyKey === activeRecord.value?.companyKey).length
})

const allVendorOptions = computed(() => {
  const map = new Map<string, { company: string; count: number }>()
  for (const r of spendRecords.value) {
    const key = normalizeCompanyKey(r.companyKey || r.company)
    if (!key) continue
    const cur = map.get(key) || { company: r.company || key, count: 0 }
    cur.count += 1
    map.set(key, cur)
  }
  return Array.from(map.entries())
    .map(([companyKey, v]) => ({ companyKey, company: v.company, count: v.count }))
    .sort((a, b) => b.count - a.count || a.company.localeCompare(b.company))
})

const vendorAliasEntries = computed(() => {
  const map = db.value?.vendorAliasMap || {}
  return Object.entries(map)
    .map(([aliasKey, canonical]) => ({ aliasKey, canonical }))
    .sort((a, b) => a.canonical.localeCompare(b.canonical) || a.aliasKey.localeCompare(b.aliasKey))
})

function toggleCategoryFilter(cat: string) {
  selectedCategory.value = selectedCategory.value === cat ? 'all' : cat
}

function toggleMonthFilter(month: string) {
  selectedMonth.value = selectedMonth.value === month ? 'all' : month
}

function toggleUnclassified() {
  selectedCategory.value = selectedCategory.value === '待分类' ? 'all' : '待分类'
}

function toggleMissingVendor() {
  onlyMissingVendor.value = !onlyMissingVendor.value
}

function filterByVendor(company: string) {
  searchQuery.value = searchQuery.value === company ? '' : company
}

function applyPivotCell(ym: string, cat: string) {
  if (/^\d{4}-\d{2}$/.test(ym)) {
    selectedYear.value = ym.slice(0, 4)
    selectedMonth.value = ym.slice(5, 7)
  }
  selectedCategory.value = cat
}

function resetFilters() {
  selectedMonth.value = 'all'
  selectedCategory.value = 'all'
  onlyMissingVendor.value = false
  searchQuery.value = ''
}

function toggleSortMode() {
  sortMode.value = sortMode.value === 'date_desc' ? 'amount_desc' : 'date_desc'
}

function onRowClick(row: InvoiceDbRecord) {
  if (batchMode.value) {
    toggleBatchRow(row.id)
  } else {
    openInvoiceDrawer(row)
  }
}

function toggleBatchRow(id: string) {
  const next = new Set(selectedBatchIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  selectedBatchIds.value = next
}

function toggleSelectAllVisible() {
  const next = new Set(selectedBatchIds.value)
  if (isAllVisibleSelected.value) {
    for (const r of visibleRecords.value) next.delete(r.id)
  } else {
    for (const r of visibleRecords.value) next.add(r.id)
  }
  selectedBatchIds.value = next
}

function clearBatchSelection() {
  selectedBatchIds.value = new Set()
}

async function applyBatchCategory() {
  if (!db.value || selectedBatchIds.value.size === 0 || !batchTargetCategory.value) return
  savingBatch.value = true
  try {
    const targetCat = batchTargetCategory.value
    const now = Date.now()
    const vendorKeys = new Set<string>()
    let directCount = 0
    let syncedCount = 0

    for (const r of db.value.records) {
      if (selectedBatchIds.value.has(r.id)) {
        r.category = targetCat
        r.categorySource = 'manual'
        r.updatedAt = now
        directCount++
        if (batchSyncSameVendor.value && r.companyKey) {
          vendorKeys.add(r.companyKey)
        }
      }
    }

    if (batchSyncSameVendor.value && vendorKeys.size > 0) {
      for (const vk of vendorKeys) {
        db.value.vendorCategoryMap[vk] = targetCat
      }
      for (const r of db.value.records) {
        if (!selectedBatchIds.value.has(r.id) && r.companyKey && vendorKeys.has(r.companyKey)) {
          r.category = targetCat
          r.categorySource = 'vendor_map'
          r.updatedAt = now
          syncedCount++
        }
      }
    }

    await saveInvoiceDb(props.password, db.value)
    selectedBatchIds.value = new Set()
    const total = directCount + syncedCount
    ElMessage.success(
      syncedCount > 0
        ? `已批量归类 ${total} 张发票为「${targetCat}」（含同供应商 ${syncedCount} 张）`
        : `已批量归类 ${directCount} 张发票为「${targetCat}」`
    )
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      emit('auth-expired')
      return
    }
    ElMessage.error(err?.message || '批量保存分类失败')
  } finally {
    savingBatch.value = false
  }
}

function handleExportExcel() {
  if (filteredRecords.value.length === 0) return
  try {
    const filename = exportAnalyticsExcel(filteredRecords.value, {
      year: selectedYear.value,
      month: selectedMonth.value,
      category: selectedCategory.value,
      dateBasis: dateBasis.value
    })
    ElMessage.success(`已导出 ${filename}（共 ${filteredRecords.value.length} 条）`)
  } catch (err: any) {
    ElMessage.error(err?.message || '导出 Excel 失败')
  }
}

async function loadDb(showToast = false) {
  if (!props.password.trim()) return
  loadingDb.value = true
  dbError.value = ''
  dbMissing.value = false

  try {
    const result = await fetchInvoiceDb(props.password)
    if (!result) {
      db.value = null
      dbMissing.value = true
      return
    }
    db.value = result
    hasLoadedOnce.value = true

    // 首次加载时自动选中最新年份
    if (selectedYear.value === 'all' && availableYears.value.length > 0) {
      selectedYear.value = availableYears.value[0]
    }
    if (showToast) {
      ElMessage.success(`统计数据库已刷新（共 ${spendRecords.value.length} 张有效发票）`)
    }
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      emit('auth-expired')
      return
    }
    dbError.value = err?.message || '读取统计数据库失败'
  } finally {
    loadingDb.value = false
  }
}

async function loadDrawerPdf(record: InvoiceDbRecord) {
  drawerPdfUrl.value = ''
  drawerPdfError.value = ''
  loadingDrawerPdf.value = true
  try {
    const res = await fetchInvoiceFileUrl(props.password, record.path, false)
    if (activeRecord.value?.id === record.id) {
      drawerPdfUrl.value = res.url
    }
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      drawerVisible.value = false
      emit('auth-expired')
      return
    }
    drawerPdfError.value = err?.message || '加载发票原件失败'
  } finally {
    if (activeRecord.value?.id === record.id) {
      loadingDrawerPdf.value = false
    }
  }
}

function openInvoiceDrawer(record: InvoiceDbRecord) {
  activeRecord.value = record
  editCompany.value = record.company || ''
  editCategory.value = record.category || '待分类'
  editNote.value = record.note || ''
  applyToSameVendor.value = Boolean(record.companyKey)
  drawerVisible.value = true
  loadDrawerPdf(record)
}

function openMergeDialog(prefillCompany?: string) {
  mergeCanonical.value = prefillCompany?.trim() || ''
  mergeAliases.value = []
  aiSuggestionError.value = ''
  mergeDialogVisible.value = true
}

async function runAiVendorSuggestions() {
  const keys = getApiKeys()
  if (keys.length === 0) {
    ElMessage.warning('请先在「设置」页配置 Gemini API Key')
    return
  }
  loadingAiSuggestions.value = true
  aiSuggestionError.value = ''
  aiSuggestionsChecked.value = false
  try {
    const list = await suggestVendorMergesByGemini({
      apiKey: keys[0],
      modelId: getModelId(),
      vendors: allVendorOptions.value
    })
    aiSuggestions.value = list
    aiSuggestionsChecked.value = true
    if (list.length > 0) {
      ElMessage.success(`AI 识别出 ${list.length} 组可合并的同名供应商`)
    }
  } catch (err: any) {
    aiSuggestionError.value = err?.message || 'AI 识别失败，请稍后重试'
  } finally {
    loadingAiSuggestions.value = false
  }
}

function dismissAiSuggestion(id: string) {
  aiSuggestions.value = aiSuggestions.value.filter(s => s.id !== id)
}

async function acceptAiSuggestion(s: VendorMergeSuggestion) {
  if (!db.value) return
  savingMerge.value = true
  try {
    const res = applyVendorMergeInDb(db.value, s.canonical, s.aliasKeys)
    await saveInvoiceDb(props.password, db.value)
    dismissAiSuggestion(s.id)
    ElMessage.success(`已合并 ${res.updatedRecords} 张发票至「${s.canonical}」`)
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      emit('auth-expired')
      return
    }
    ElMessage.error(err?.message || '采纳合并失败')
  } finally {
    savingMerge.value = false
  }
}

async function acceptAllAiSuggestions() {
  if (!db.value || aiSuggestions.value.length === 0) return
  savingMerge.value = true
  try {
    let totalUpdated = 0
    for (const s of aiSuggestions.value) {
      const res = applyVendorMergeInDb(db.value, s.canonical, s.aliasKeys)
      totalUpdated += res.updatedRecords
    }
    await saveInvoiceDb(props.password, db.value)
    const count = aiSuggestions.value.length
    aiSuggestions.value = []
    ElMessage.success(`已全部采纳 ${count} 组建议，合并 ${totalUpdated} 张发票`)
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      emit('auth-expired')
      return
    }
    ElMessage.error(err?.message || '批量合并失败')
  } finally {
    savingMerge.value = false
  }
}

async function submitVendorMerge() {
  if (!db.value) return
  const canonical = mergeCanonical.value.trim()
  const canonicalKey = normalizeCompanyKey(canonical)
  const aliases = mergeAliases.value.filter(k => normalizeCompanyKey(k) !== canonicalKey)

  if (!canonical) {
    ElMessage.warning('请填写或选择标准供应商名称')
    return
  }
  if (aliases.length === 0) {
    ElMessage.warning('请至少选择一个与标准名称不同的别名')
    return
  }

  savingMerge.value = true
  try {
    const res = applyVendorMergeInDb(db.value, canonical, aliases)
    await saveInvoiceDb(props.password, db.value)
    ElMessage.success(`已合并 ${res.updatedRecords} 张发票至「${canonical}」并记住规则`)
    mergeAliases.value = []
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      emit('auth-expired')
      return
    }
    ElMessage.error(err?.message || '保存合并规则失败')
  } finally {
    savingMerge.value = false
  }
}

async function removeAliasRule(aliasKey: string) {
  if (!db.value?.vendorAliasMap) return
  savingMerge.value = true
  try {
    delete db.value.vendorAliasMap[aliasKey]
    await saveInvoiceDb(props.password, db.value)
    ElMessage.success(`已移除规则 ${aliasKey}`)
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      emit('auth-expired')
      return
    }
    ElMessage.error(err?.message || '移除规则失败')
  } finally {
    savingMerge.value = false
  }
}

async function saveCategoryEdit() {
  if (!db.value || !activeRecord.value) return
  savingDb.value = true
  try {
    const target = activeRecord.value
    const resolvedVendor = resolveVendorAlias(editCompany.value.trim(), db.value.vendorAliasMap)
    target.company = resolvedVendor.company
    target.companyKey = resolvedVendor.companyKey

    // 若原本是待分类且刚补录了已有分类规则的供应商，自动带出其默认大类
    let newCat = editCategory.value || '待分类'
    if (
      newCat === '待分类' &&
      target.companyKey &&
      db.value.vendorCategoryMap?.[target.companyKey]
    ) {
      newCat = db.value.vendorCategoryMap[target.companyKey]
      editCategory.value = newCat
    }

    const now = Date.now()
    let updatedCount = 0

    if (applyToSameVendor.value && target.companyKey) {
      db.value.vendorCategoryMap[target.companyKey] = newCat
      for (const r of db.value.records) {
        if (r.companyKey === target.companyKey) {
          r.category = newCat
          r.categorySource = r.id === target.id ? 'manual' : 'vendor_map'
          r.updatedAt = now
          updatedCount++
        }
      }
      target.note = editNote.value.trim()
    } else {
      target.category = newCat
      target.categorySource = 'manual'
      target.note = editNote.value.trim()
      target.updatedAt = now
      updatedCount = 1
    }

    await saveInvoiceDb(props.password, db.value)
    ElMessage.success(
      updatedCount > 1
        ? `已保存并同步归类 ${updatedCount} 张「${target.company}」发票`
        : '已保存修改'
    )
  } catch (err: any) {
    if (err instanceof DashboardApiError && err.status === 401) {
      emit('auth-expired')
      return
    }
    ElMessage.error(err?.message || '保存失败')
  } finally {
    savingDb.value = false
  }
}

function openDrawerExternal() {
  if (!drawerPdfUrl.value) return
  window.open(drawerPdfUrl.value, '_blank', 'noopener,noreferrer')
}

async function downloadDrawerFile() {
  if (!activeRecord.value) return
  downloadingDrawer.value = true
  try {
    const res = await fetchInvoiceFileUrl(props.password, activeRecord.value.path, true)
    const a = document.createElement('a')
    a.href = res.url
    a.download = res.filename
    a.rel = 'noopener noreferrer'
    document.body.appendChild(a)
    a.click()
    a.remove()
  } catch (err: any) {
    ElMessage.error(err?.message || '下载失败')
  } finally {
    downloadingDrawer.value = false
  }
}

watch([selectedYear, selectedMonth, selectedCategory, onlyMissingVendor, searchQuery, dateBasis], () => {
  visibleLimit.value = 50
  selectedBatchIds.value = new Set()
})

watch(batchMode, active => {
  if (!active) {
    selectedBatchIds.value = new Set()
  }
})

// 当「无供应商」筛选下的最后一张发票也补录完毕归零时，自动退出该筛选，避免隐藏条件锁死其他筛选结果
watch(missingVendorInScopeCount, count => {
  if (count === 0 && onlyMissingVendor.value) {
    onlyMissingVendor.value = false
  }
})

watch(
  () => [props.active, props.password] as const,
  ([isActive, pwd]) => {
    if (isActive && pwd && !hasLoadedOnce.value) {
      loadDb(false)
    }
  },
  { immediate: true }
)
</script>
