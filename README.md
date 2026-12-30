# SkalaCraft oyun güncellemeleri

Oyunlar her açılışta buradaki `<oyun>/manifest.json` dosyasına bakar. Yeni sürüm varsa yalnız değişen dosyaları
bu deponun GitHub sürümlerinden (releases) indirir, "OYUN GÜNCELLENİYOR %" ekranıyla kurar ve kendini yeniden açar.

| Oyun | Anahtar | Klasör |
|---|---|---|
| Friends From Neighborhood | `ffn` | Unity derleme klasörünün tamamı |
| Behind The Vault | `btv` | Unity derleme klasörünün tamamı |
| Party Pop | `partypop` | Electron `resources/app` |
| Party Pop 2 | `partypop2` | Electron `resources/app` |

## Yeni sürüm yayınlamak

1. Oyunu yeni sürümle derle:
   - Unity: `-executeMethod ... -releaseOut <klasör> -gameVersion 2.1.2`
   - Party Pop: `node build.js --version 2.1.2`
2. Yayınla (önce dosyalar yüklenir, sonra manifest gönderilir):
   ```
   node tools/publish.js --game ffn --version 2.1.2 --dir "<derleme klasörü>" --exe "MahalledenArkadaslar.exe"
   ```
   Party Pop için `--dir "<...>/resources/app"`, `--exe` gerekmez.
3. Önce `--dry` ile ne kadar dosya yükleneceğini görebilirsin.

Yeni bir zip dağıtacaksan zip'i **publish'ten sonra** al: klasöre `skalacraft_files.json` (kurulu sürüm listesi) yazılır.
