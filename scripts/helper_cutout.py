"""小幫手動畫去背：把綠幕版 GIF 轉成透明背景的 AVIF（src/ui/helper/）。

用法：python3 scripts/helper_cutout.py 綠幕版.gif
需要：pip install "pillow>=11.2" numpy opencv-python-headless（Pillow 要支援 AVIF）

做法：
- 綠色程度 gn = G − max(R, B)：綠幕 ≥ 59，角色（白杯蓋、黃紙、黑眉毛）≈ 0。
- gn ≥ 30、而且跟畫面邊緣那一大片綠連在一起的才算背景；臉上抖動出來的零星綠點不算（不會破洞）。
- 去綠溢色：綠色不超過紅、藍較大者。
- 柔化 GIF 抖動雜點、用 premultiplied 平均縮小：邊緣平滑，不帶綠也不帶黑。
- 透明區填上鄰近顏色，壓縮時不滲色。
- 用 AVIF：比 WebP 小很多（同樣的動畫 WebP 要 4 MB 以上）。
- 每一格都用（24 fps）；飄進來播 1.5 倍速，才不會又卡又慢。
"""
import sys
from PIL import Image
import numpy as np, cv2

X0, Y0, X1, Y1 = 250, 92, 1280, 672   # 所有幀裡角色出現的範圍
OUT_W = 480

def key(a):
    a = a.astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    gn = g - np.maximum(r, b)                   # 綠色程度：綠幕 ≥ 59，角色 ≈ 0
    # 綠的點要跟外面那一大片綠幕連在一起才算背景；臉上抖動出來的零星綠點不算（不然會破洞）
    cand = (gn >= 30).astype(np.uint8)
    n, lab = cv2.connectedComponents(cand, connectivity=8)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(edge))
    alpha = (~bg).astype(np.float32)
    # 去綠溢色：綠色不超過紅藍的較大者
    g2 = np.minimum(g, np.maximum(r, b) + 4)
    rgb = np.dstack([r, g2, b])
    return rgb, alpha

def frame_rgba(img):
    a = np.asarray(img.convert('RGB'))[Y0:Y1, X0:X1]
    rgb, al = key(a)
    # 柔化 GIF 的抖動雜點（只動顏色，用 premultiplied 平均，背景不會滲進來）
    pm0 = cv2.GaussianBlur(rgb * al[..., None], (0, 0), 1.0)
    w0 = cv2.GaussianBlur(al, (0, 0), 1.0)
    rgb = np.where(al[..., None] > 0, pm0 / np.maximum(w0[..., None], 1e-4), rgb)
    # 先在原尺寸做 premultiply 再縮小，邊緣才不會帶綠或帶黑
    pm = rgb * al[..., None]
    pm = cv2.GaussianBlur(pm, (0, 0), 0.7)
    al = cv2.GaussianBlur(al, (0, 0), 0.7)
    h = round((Y1 - Y0) * OUT_W / (X1 - X0))
    pm_s = cv2.resize(pm, (OUT_W, h), interpolation=cv2.INTER_AREA)
    al_s = cv2.resize(al, (OUT_W, h), interpolation=cv2.INTER_AREA)
    rgb_s = pm_s / np.maximum(al_s[..., None], 1e-4)
    al_s[al_s < 0.04] = 0
    out = np.dstack([np.clip(rgb_s, 0, 255), al_s * 255]).astype(np.uint8)
    # 透明區填上最近的前景色，壓縮時不滲色
    solid = out[..., 3] > 0
    src2 = np.where(solid, 0, 255).astype(np.uint8)
    _, lab = cv2.distanceTransformWithLabels(src2, cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL)
    zs = np.argwhere(src2 == 0)
    ty, tx = np.where(~solid)
    if len(zs):
        k = np.clip(lab[ty, tx] - 1, 0, len(zs) - 1)
        out[ty, tx, :3] = out[zs[k, 0], zs[k, 1], :3]
    return Image.fromarray(out, 'RGBA')



def main(path: str) -> None:
    src = Image.open(path)
    durs = []
    for i in range(src.n_frames):
        src.seek(i)
        durs.append(src.info.get('duration', 42))
    cache = {}

    def F(i):
        if i not in cache:
            src.seek(i)
            cache[i] = frame_rgba(src)
        return cache[i]

    out = 'src/ui/helper/'

    def save(name, idx, loop, speed=1.0, d=None):
        """每一格都用（24 fps，動作才順）；speed > 1 播快一點"""
        fs = [F(i) for i in idx]
        ds = [d] * len(idx) if d else [round(durs[i] / speed) for i in idx]
        fs[0].save(out + name, save_all=True, append_images=fs[1:], duration=ds, loop=loop, quality=60, speed=6)
        print(name, len(fs), 'frames', sum(ds), 'ms')

    save('arrive.avif', range(10, 127), 1, speed=1.5)  # 飄進來（第 10 格是探頭的樣子；76 格左右停好），1.5 倍速
    save('idle.avif', range(127, 207), 0)  # 待機眨眼：127→207 接回去最順（原速）
    save('leave.avif', list(range(126, 9, -3)), 1, d=30)  # 飄回去（倒著播、快）
    F(10).save(out + 'peek.webp', quality=85, method=6, alpha_quality=95, exact=True)  # 探頭
    F(127).save(out + 'still.webp', quality=82, method=6, alpha_quality=95, exact=True)  # 不支援 AVIF 時用


if __name__ == '__main__':
    main(sys.argv[1])
