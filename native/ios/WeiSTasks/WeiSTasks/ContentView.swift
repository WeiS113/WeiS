import SwiftUI

struct ContentView: View {
    @StateObject private var store = TaskStore()
    @State private var pairingCode = ""
    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("WeiS Tasks").font(.largeTitle.bold())
                    Text("把 WeiS、Apple 提醒事项和 iPhone 小组件连接起来。").font(.subheadline).foregroundStyle(.secondary)
                }.frame(maxWidth: .infinity, alignment: .leading)
                if !store.isPaired {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("连接 WeiS 账号").font(.headline)
                        Text("在 WeiS 网站的 Planner → 同步页面生成 8 位配对码。").font(.footnote).foregroundStyle(.secondary)
                        TextField("输入 8 位配对码", text: $pairingCode).keyboardType(.numberPad).textContentType(.oneTimeCode).textFieldStyle(.roundedBorder)
                        Button { Task { await store.pair(code: pairingCode); pairingCode = "" } } label: {
                            if store.isBusy { ProgressView().frame(maxWidth: .infinity) } else { Text("连接 WeiS").frame(maxWidth: .infinity) }
                        }.buttonStyle(.borderedProminent).disabled(pairingCode.count != 8 || store.isBusy)
                    }.padding().background(.thinMaterial, in: RoundedRectangle(cornerRadius: 20))
                } else {
                    HStack {
                        Label("已连接 WeiS 账号", systemImage: "checkmark.icloud.fill").foregroundStyle(.green)
                        Spacer()
                        Button("断开", role: .destructive) { Task { await store.disconnect() } }.font(.caption)
                    }
                    Button { Task { await store.sync() } } label: {
                        Label(store.isBusy ? "同步中…" : "立即同步提醒事项", systemImage: "arrow.triangle.2.circlepath").frame(maxWidth: .infinity)
                    }.buttonStyle(.borderedProminent).disabled(store.isBusy)
                }
                if !store.message.isEmpty { Text(store.message).font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading) }
                if !store.error.isEmpty { Text(store.error).font(.footnote).foregroundStyle(.red).frame(maxWidth: .infinity, alignment: .leading) }
                HStack {
                    Text("待办").font(.headline)
                    Spacer()
                    Text("\(store.tasks.filter { !$0.completed }.count) 项未完成").font(.caption).foregroundStyle(.secondary)
                }
                List {
                    ForEach(store.tasks) { task in
                        HStack(spacing: 12) {
                            Image(systemName: task.completed ? "checkmark.circle.fill" : "circle").foregroundStyle(task.completed ? .green : .secondary)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(task.title).strikethrough(task.completed)
                                if let date = task.due_date { Text(date + (task.due_time.map { " · " + $0 } ?? "")).font(.caption).foregroundStyle(.secondary) }
                            }
                        }
                    }
                }.listStyle(.insetGrouped)
            }.padding().toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { Task { await store.sync() } } label: { Image(systemName: "arrow.clockwise") }.disabled(store.isBusy || !store.isPaired)
                }
            }.task { if store.isPaired { await store.sync() } else { await store.load() } }
        }
    }
}
