# Maintainer: Raul <raulkong878>
pkgname=keychron-launcher-linux
pkgver=1.0.0
pkgrel=1
pkgdesc="Native 1:1 Offline-First Linux Desktop Application for Keychron Launcher (WebHID/WebUSB, Auto-Sync, RGB-Safe)"
arch=('any')
url="https://launcher.keychron.com/"
license=('MIT')
depends=('electron44' 'nodejs')
install=keychron-launcher-linux.install
options=('!strip')

package() {
  local srcdir_root="${startdir}"
  local appdir="${pkgdir}/usr/lib/${pkgname}"

  install -dm755 "${appdir}"
  cp -r --no-preserve=ownership "${srcdir_root}/package.json" "${appdir}/"
  cp -r --no-preserve=ownership "${srcdir_root}/src" "${appdir}/"
  cp -r --no-preserve=ownership "${srcdir_root}/scripts" "${appdir}/"
  cp -r --no-preserve=ownership "${srcdir_root}/assets" "${appdir}/"
  cp -r --no-preserve=ownership "${srcdir_root}/web-bundle" "${appdir}/"

  install -Dm755 "${srcdir_root}/bin/keychron-launcher" "${pkgdir}/usr/bin/keychron-launcher"
  install -Dm644 "${srcdir_root}/keychron-launcher.desktop" "${pkgdir}/usr/share/applications/keychron-launcher.desktop"
  install -Dm644 "${srcdir_root}/assets/keychron-launcher.svg" "${pkgdir}/usr/share/icons/hicolor/scalable/apps/keychron-launcher.svg"
  install -Dm644 "${srcdir_root}/udev/70-keychron-launcher.rules" "${pkgdir}/usr/lib/udev/rules.d/70-keychron-launcher.rules"
}
