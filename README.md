# Launcher Dashboard

Minecraft 伺服器管理桌面程式。此公開倉庫包含完整原始碼，以及按日期整理的 Windows EXE 釋出檔。

## 下載

- [直接下載目前版本 v.2712.11.24（Windows EXE）](https://github.com/CYC-WHLD/Launcher-Dashboard/releases/download/v.2712.11.24/Launcher.Dashboard.exe)
- [下載完整專案原始碼與釋出檔（ZIP）](https://github.com/CYC-WHLD/Launcher-Dashboard/archive/refs/tags/v.2712.11.24.zip)

也可以從 GitHub 頁面選擇 **Code → Download ZIP** 取得目前專案快照。EXE 原始檔位於 `releases/20270102/v.2712.11.24/Launcher Dashboard.exe`。

## 從原始碼建置（Windows）

需要 Node.js、Rust stable MSVC toolchain 與 `llvm-rc`。

```powershell
cd frontend
npm ci
npm run build
cd ..
cargo build --release -p mc-server
cargo build --release --manifest-path desktop/Cargo.toml
```

桌面程式輸出於 `desktop/target/release/launcher-dashboard.exe`。

## 授權

本專案採用 MIT License，詳見 [LICENSE](LICENSE)。
