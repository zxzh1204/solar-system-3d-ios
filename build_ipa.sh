#!/bin/bash
# 太阳系 3D 观测台 · iOS 一键编译脚本（在 Mac 上运行）
# 用法：
#   cd SolarSystem3D-iOS
#   bash build_ipa.sh                # 自动签名（需要已在 Xcode 登录 Apple ID）
#   bash build_ipa.sh unsigned      # 不签名，产出未签名 IPA（配合 Sideloadly / AltStore）
# 产出：当前目录下 SolarSystem3D-v1.10.1.ipa
set -e
cd "$(dirname "$0")"

MODE="${1:-signed}"
OUT="SolarSystem3D-v1.10.1.ipa"
BUILD=build

echo "==> 检查 Xcode"
if ! command -v xcodebuild >/dev/null; then
  echo "错误：未找到 xcodebuild，请先从 App Store 安装 Xcode 并首次启动一次。"; exit 1
fi
xcodebuild -version

rm -rf "$BUILD" Payload "$OUT" ExportOptions.plist

if [ "$MODE" = "unsigned" ]; then
  echo "==> 编译未签名 .app（配合 Windows 上的 Sideloadly / AltStore 安装）"
  xcodebuild \
    -project SolarSystem3D.xcodeproj \
    -target SolarSystem3D \
    -configuration Release \
    -sdk iphoneos \
    -derivedDataPath "$BUILD" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
    CODE_SIGN_IDENTITY="" DEVELOPMENT_TEAM="" \
    build
  mkdir -p Payload
  cp -R "$BUILD/Build/Products/Release-iphoneos/SolarSystem3D.app" Payload/
  zip -qry "$OUT" Payload
  echo "==> 完成：$OUT（未签名）"
  echo "    Windows 上用 Sideloadly / AltStore 载入此 IPA + 你的 Apple ID 即可安装到 iPhone/iPad。"
  exit 0
fi

echo "==> 编译并归档（自动签名）"
TEAM=$(security find-identity -v -p codesigning 2>/dev/null | grep "Apple Development" | head -1 | sed -E 's/.*\(([A-Z0-9]{10})\).*/\1/')
if [ -z "$TEAM" ]; then
  echo "错误：本机没有开发证书。请先打开 Xcode → Settings → Accounts 登录 Apple ID，"
  echo "      再打开本工程在 Signing & Capabilities 里点一次 Team。"; exit 1
fi
echo "    使用 Team: $TEAM"

xcodebuild \
  -project SolarSystem3D.xcodeproj \
  -scheme SolarSystem3D \
  -configuration Release \
  -sdk iphoneos \
  -derivedDataPath "$BUILD" \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM" \
  archive -archivePath "$BUILD/SolarSystem3D.xcarchive"

echo "==> 导出 IPA"
cat > ExportOptions.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>development</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
  <key>compileBitcode</key><false/>
</dict>
</plist>
EOF
xcodebuild -exportArchive \
  -archivePath "$BUILD/SolarSystem3D.xcarchive" \
  -exportOptionsPlist ExportOptions.plist \
  -exportPath .

IPA=$(ls -t *.ipa | head -1)
[ "$IPA" != "$OUT" ] && mv "$IPA" "$OUT"
echo "==> 完成：$OUT"
echo "    安装方式（任选其一）："
echo "    1) Xcode → Devices and Simulators → 拖入 IPA"
echo "    2) Apple Config 2 → 拖入 IPA"
echo "    3) Windows 上用 Sideloadly / AltStore 载入此 IPA"
echo "    首次安装后需在 设置 → 通用 → VPN与设备管理 里信任开发者证书。"
