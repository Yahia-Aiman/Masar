#!/usr/bin/env python3
"""
Masar Auto-Sync Browser Extension Builder v3.0 (Chrome / Edge — Manifest V3)
- Clean Masar-UI 3-Step Workflow:
  Step 1: Discover & confirm your Teams courses
  Step 2: Pull Deadlines, Exams, Assignments & Grades from Posts (All courses or current channel)
  Step 3: Pull Lectures, Labs/Sheets & Sections from Shared/SharePoint (All courses or current channel)
- 3-Layer Course Attribution (Teams Header + document.title + SharePoint webTitle + /sites/ slug)
- Recursive SharePoint REST + DOM Folder Walker (captures ALL folders: Lectures, Labs, Sections, Sheets, etc.)
- Auto-fetches small Grade PDFs/Images using browser SharePoint session for instant inline preview in Masar!
- Safe Anti-Ban WhatsApp Web watcher for user-selected college groups
"""

import base64
import io
import json
import zipfile
from pathlib import Path



_EXTENSION_ICONS_B64 = {
    "icon16.png": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAClElEQVR4nG2Tz2tUdxTFP/e+98aZyaiM2OlMYmK1REGNtWoiRahUwVXwH+hSDbhxWwhdCIob/wN/rNyJC3EjQhcilkqCgqXaRtKmPhNmDE3V1JlJ5vve93YxL2lSvKsvXy7n3HPuuQJQGxg+K+j3hvUBCggfLwO8IHOGv1SPJ69JbWDktEhwHTxmtqZXujDZn0gX08yyt2KWnpFa//AbVCuY+YwdEMxSzFJEAlQD0jTBe08QBIioR0Txfj5EpJKx6OqclhJFPYRREeeauE6TQmEj+XyeVrtFZ7mlgoJIRTNd60ok4Og3Vzg5epNC4RMg5dz5q4xfuE25XCVJHCIKYOsME1ES12JrZYhq72HevX3JfONnBnd/xZ69g8R//sHc7BS5XD5TjOj/uDHzbNt+giAQ4pn7ONfm8PAoYQgTj+/g3PIKO+t0g+DTDsVSlb7+r/lncZ7ZVw+pVD9n6MAxGo0WL379kXyxhK1RvQogorikTbV2hE2be6nPPeLvhWmG9h+n1tvDs6cPaPz+EpoJvuMgW+uaCQzVkP7PTuC9J575gSCMODQ8SuLg6ZN77Dp/in0XvyUql7AkBRHCVfOSNuUtg9S2HeXtwjRzr39ix85DDH15kOlfZljsXeaL704ThCHuQ5sXl2+RK5fI1ij41PFpbQQRx6uZe7RbC+zZdwxhkcnJu/z12zSd+js67z+wODWLhgEYJrWBEVuREEWlrheuifcpheJGVJWlpSau2aa0s0rYk+f98xjNhV3v1kbZLFWzrhcA3qeYGYEGSKCkSw7znqCQ89CNsiIyLigiot3cR/+tSEPCMAIRzBu6ISIsbkCQlSiPaz2euGGWjGHEQLp6fpmsdRdqZuYtxYjNkrF6PHHjX42wIUc3PIxIAAAAAElFTkSuQmCC",
    "icon48.png": "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAIXElEQVR4nNWaTWxVxxXHf2fu3PfFM9ji0/jhEApR0kASiE0alChp8yWRqGoXbNpFFTWLpEpVKVJ3lbrpolKrqF1ValNl067aTRcJTUJQUCtQsIGQtBBQC9gxNjjGwXZ4X/feOV3c+z4MfvazXQIc6cnS89zx/z8z5zfnzliYFfs8+EsE0F3ofw7PfB/VPUABSPPVRgUYQeQwkfvz2MjAO9drBJBG+/gXGwp9/cazvwB9FjGgDlX9irUn4kSoaQB510Xhzy6NDA40m0gMPGHhUNjd2/+SYH4nxljnIo2fFMMso19p1DUY44k6FyrulbHhgTdqmqXmZn1h9w+ttW84F9Ye8m6R6BahUWzEShiGL10eOfpH2OcJwMa7Ht0J7qiqCvFom1srtmU4QEVEweweHTpywgCohq+LGAsKt694AAOKiLGq4esAsrG372nEe09VHbe3+OZwImLQ6Bnj1LwY675FqFlSqILBqXnRCLonXlpyp4w+sVaHoHusIj3J4C8blSJzd9FqH1ls++ZHVRVFeqwI/iI0zhtRWCUBQUMM4Hk+c41PEFTiBjL7AWt9aGGuOUTw7XIEX9cd+ZUFBJltQYTStXFUw9lKRVi7bvMNOgXhiy8uEUVhyxlqjmUbEDEE1S/Z0LOHx7/1a8KwhIhB1WFtjsmJf/PBe68iSYoZYygVZ7h/xxP86Ce/pVpVRAzOOTIZ4fy5s/zmVz/AmPZS8v+QuIKqo/fuZ7A2h4iHGIuIh/WzXBw+RBB8idQ3dsE5R/8jL5DOWIzx8Lz4k05bPjr+HuXSDMa0Vwgs04DgXJUV+Y1s2PgNguBLQEAdIh7l4hUujhzC2izgEBHCoMLqtQW+vv0xyiVN+lCMEaamypw8cYBUOku8Ld1kAyKGICjR3fMouRXrcS5ARFBVfD/H+OVBpqeG8bw0qvFSqVSKbN/xBF2rOwhDl7R3pDPCmdNHuXzpPKlUpu0KeJkzoHiez6bNT6EuopGk8R8fvvA+zZhRVTybYlf/Xpyjqb2AwrGBtxPh7RN9yQZEDGFYorNrG6vXPVhP3thUhpnpYcbHBrA2Xg4ihmq1RKH3PrZue4BKWTHGJLNlGL88waenDpPJ5HCuveWzLAMgRFGVQu+TpPw8qvFLUkyfDKMj/6RUmsAYn7gAE4JqmZ27niWb8+oiVR3pNHxy8iBTU58ne0b7Vc2SDahGpFMr6el9kiiqNHVlCMMyI0Pv18UDOBeyIt/JQ7ueJag2duF4ZpRjA/vjDWwR4pdsQMQQBkXWrN/Jqs4thGG5nozWzzJ55TSTE6fqy8cYQ7lcZOs9/fQUClSrrr5XpNPC0IWzXDj/Men04pbPkg3U2L9p81OIsTRGTfGMz8jQQYJ6TjTa9/XvxXiNWkdVsT4cH9xPpXKtqf1NNSC4qMH+MGgIFWMplycZHfkH1maYxf41MfsrZZqS3WN6qsLJjw6SSrXP/mUZEDEEYTP7q8QjHOHbHOOXBpmeGpqH/REi8W6czsCZ0x9yeezcoti/LAM19hduYH8crdj/cP9eXPNByDLYv2QDzexfsxj2b7qPr217gEqlNftVXVxCt1GBLtnAktn/8Nzs//jkQaaujmP9FIigYYSrBqCKeDehGq2zf9N87G9QaX72w/GB/dh0mqgcEMwU8VfmyG5cjXgewdVryZjNPyNtvw/U6v7uwmOs6tpCEBQbdb+f48rn/+LKxCmszdXZXyzOsOPBb9JTKFAuN7PfcO6/Zxga+gQbeaR7VnH/K3vp3LkFL5OiOjnD2NvHuPCng4DEs9EiwRcxAwuzP7ye/a4F+y2cOP53ilNT5DdvoO/3r7Lx24+Q6spj0j65TWu496ffZfvPv4eGEfPtzm0aaLC/u132h7W6/3EqZZI3rIT90xU+/uggvpdi649fIFdYQ+XzqVisU6JKSOnSVXq+8wjdz/cRzpRb5kRbBprZn53Fftea/eUa+/OEYYzbGvvPfnqUseGzrLq7QOdDdxPMlDApm1AIxAhihKgasu7JHWCk5SS0OQNLq/sfblH3Dw68jQsjbD4TC3dzqBOByOF35DDWa7nJLWigxv5VXVtZvfaBOHmT0fe89Dzsv5ctW3dQLiVvXc7h+1JnfzbfQWn8C4LpImLnSFLnEN9SujiBqwSImZtGbcyAEEUVeu96mnSmCxFBPIuIwU91zMn+arVM3+69dHTE7awVxBhyOYnr/qvj+NkslfGrjO0/RqozjwsdGjnUKRpGGN+iQcjFv32I+F5LCi2IUdWQdLqTtet3Urx2mSgq189+wrDEZxcO3FD35/NdbLtnN5OT0wRVTViuVCswePQtrPXRKMKuyHDuD++QK6yh+/k+NIhQpxhriCohp3/5VyaP/Qe/I4e2KLOlu3f3AhWUImLx/RVofIYaf5cso/pJRN2w4nmWTDYfJzSN7HCqlIrTjQMrkXjUo4gNz+1i7WP346/MUvxsgtG3Brh68jx+RxadK0faNxCbcC6uIutqkp8y10WOKpGLagPfeEDkxvOepFE4U4778zxcEGJ8i82lW458LawqwcLno5IsE2YBpWbuxuaSvB7O5U2v/wIAf1Uu6UpB0qC6oHhVAiPoxWRKF1xKc39ada5zflq2jxzqkiROknk+MSKCoBeNIoeTC47Fvw7dslAHBkUOGyPuzeSC41ZdpS4hRMBhxL1pRocHD6i6D4zxTHyVebuHRsZ4RtV9MDo8eMAAiNjXVF2YZObtvJRcUoOFIvY1AAP7vNGhIyeiSF82xnrEBcttOBMaAWKM9aJIXx4dOnKiftF9J/+rQVILHQphnzc2PPCGc9EeVX1XRESM9aSde56bFM0aVPVd56I9sfh9Xqz5hpG98/7d5n8cX9IILRvikAAAAABJRU5ErkJggg==",
    "icon128.png": "iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAARm0lEQVR4nO2dbYxcV3nHf89z7szsqxO/ZLNer9d2gDikTgK1vbaTUidVQ5BQSkTYIARFTSXUViofilpBESiyQKBUFV8qIT6gIpUG5DogqGjBAgkiCn4nGJtYeXXWXq/XL8nau+vdnZl7ztMPd3b9ghPvzM7uvPj+pJHs2XvvuTPP/5zz/M/LHWF+KAwI7PIzb3Sv3bZGCVstWL8Z2xBaBLsHJJpnWTcZFhtyBGNahD2isj+ge0de3zN4+ZgBB7sMCJWWIhWed1Xge3u3rgrOfzSYPiZwn4gsQQTMko9iFd/fTY2IzvwDzDCzMYPDKuEH6t3OoaG9p5IDKhdCBQLYHsFzMcDtvZs2qOpnQD6i6joNw0IALCTRl5nra/nlpDAb0JnvUlRUEYQQ/DjYsyGEr50ZOng0Oe5ybOZKOQKQ0iv09Gxab5F+FuTjqi4bggdCnPxdtMzrpswdSyoXBhqpOkLwBbBnJA5PDw8ffJGkslnpdUPmWDMHXOmCobtvyxcscvtUoyfBsiEUfUmhEYgjDf5CIsl3LBGYlb77rGr0pEVuX3ffli+QtBpWitlcLngjkmZlRd/GlRHRt5xzj4QQQ7AYSQNeBxhmHpVINcJ7vzsmfvL8iUOn59Il3CB4Aw52+e7eTZvFuR+K6EoLcZzW9LrEwLxoFJmF0+b9h0aGDh6YieFbnfQ2XcD2CHb5ntWbnxDndguy0nwcl+xcGvz6Q0Ai83EsyEpxbnfP6s1PJMHf/pYW/PoC2J40Hd19mx4Xl9mJsdTMByT18nWPSGTmA8ZScZmd3X2bHofn4iSm1zn8D996SmFHuL13Y7+66CfAkiTxlDklFSn1gvnEkDEWfPyBM0OH9s/E9sqjrhWAAta1bkuX8/xORLrMfChZu5SGw4KIUzM76x33nj2+7ywlKz9zxDWBHRBAIm/fFtUuMx+nwW9kRM18LKpdkbdvA1KK8SxXBDfJFleu7v+caPTwFQlfSkNTSgw1enjl6v7PJUnh5TGCkhqeUthht/VufUekdgixDmx25C+l8TEEw2QiDrLx3NDeV+EpgR2h1AK8IIBF6r+o6pYQkqyvlnecUlWEYEHVLYnUfxGwUsyRmcywZ+396y34w2AZSGt/E1KaH5CiqLtv+PVfvwhPqcIvFMBC8fOqLoeZkQa/GRHMTNXlLBQ/n7z1CxWANWs2d+dNXxWx1tIcUiqA5sQQMJOpnIR3DA4eGFGAPPIxp66NYJ40+M2MEMw7dW155GOQrOxxBHvcMJA0+E2PIIZBsMdhwElPz6bVFukLItJhaf9/M2AiImY2IXG4O0LdA0nwQyBdunUzIGYWRLQDlQc0aNiSLN2zOS0hSmkGzBAhaNiimPQnsZe06b9pEMEMTPoVoa3Wt5NSI4Q2FWxDad1+2v/fPKhZQLANms743cxIlNb6m5xUADc5zdP8i8x7IHM+exhFBJmHkTKrzR7KJhGAEHwR7/OVi0CUKGqp7FQR4rhAsVioqHQDVJRsrrWi8udDEwhACKFIe8dKOpf0EUKRckezRRxx8RJvvnGstNlp7mNiSfCLLF/RS9ftvXhf3pSKYajC9PQUJ44fRbS88udLwwtARPE+z30bP82aOx6hWLh0eVv1HAjmyeU6OPL8Nzk7cohs7hbM3nIjzXXLLxam+fATn2PL/fczOQFaxgL6EKC9A/77+8/w0rF9tHfcSrLZdnFocAEIPp7i1qXvoqt7I1OTb1JJ7ZnyBV5/9Ueoy5TWw8yxdBEK+Sl6+97N+rs2cnHUYyZzHlNNNn0bF0cDe375faJMtqL7nw8N7QJElNhPs3LV/eRyS4GAiM75BZDJtHP+zGHGLg4SRa2U84wFEaVQmGLDPdvp6MxhBqrllZ9rUV5+6TAjI6+SzbYSwuImgg0tADNPNruEvrV/niSAZWfhhmrEycGf4X2ecnOHEDxtbbewsf+DFAuUfT4YUST85sD/Ehcruf/507ACEFHieIqly+/i1mV3EsdTlPdxDNUsE+OnGDm9n0ymrSwbpqoU8pP0rd3A6jV3UCgEVOdevpkRRcq5s6McO/p/5Fraa2IDG1YAyRpHz5p1j6Cu/L7TLJDJtHHm9H4mxk+hWu41BO89/dv+giiirNxhpvxci3Ds97/m3LkTRFG27GtUgwYVgGChSEvLcrp7thHH02Vl/jPX8D7PycGfoRpRrvXzvsiSW1Zw94b3UchTdvkiQlw0fnPgx7goU1b51aQhBSAiFONJenofoKNzFaHs/ttwUStjF45z9szzRFFrWc2viJCfvsQ99z3EbV3LKBZDWf13CIFsVhkeHuKlF/eTy7UtevI3Q0MKYGbfyqq+B6/4/9wxCziXZejEz4kLE6XBnzLOL5X/no3vL+u8K68QZeC3h3YzPTWOljNwUGUaUABXe/9icbKC5tcRFyY4eeLnOJctu/YXZ73/JvLTVnb5qsr0lOf5g7uJMjnm8ZzHedNwArjW+5uV9Vg8zAJR1Mq5M88zduE4LmqlvP7/au/vfShrMV0IgVxOeOnF5xkefrnk/Wu3HLPhBNAM3t9F1NT7X0lDCSD1/tWnoQSQev/q00ACSL3/QtAwAki9/8LQMAJIvf/C0CACSL3/QtEQAki9/8LREAJIvf/CUfcCSL3/wlL3Aki9/8JS5wJIvf9CU9cCSL3/wlPXAki9/8JTxwJIvf9iULcCSL3/4lC3Aki9/+JQlwJIvf/iUZcCSL3/4lGHAki9/2JSdwJIvf/iUncCSL3/4lJnAki9/2JTVwJIvf/iU1cCSL3/4lM3Aki9f22oGwGk3r821IkAUu9fK+pCAKn3rx11IYCbzvuLICqI06tfKuXnnfOkDp4TePN4fykllaEQ4wtFgg+zv9QjKkjk0GwGzTgs2KL8ik/NBXCt98/nR8uqwUny187IqT2MXTheQfN/tfefGPdljd6FEGhtVY4eudL7X1N+qcbH41OYGa0rl9HWdxud61cRdbYiIkyPjDL+ymkmB8+SPz+Ga8niWrOYX9iupOYCqLb3Tx72OHeq7f1zubarKq44JRQ9xYtT3PYnd9Pz6BaW9b+L7LJONBvNfl4LAT9dZHpklHPPHeXUD/cyduwk2aUdyfUWqDWoqQBElGLxErfd/t5Z719e8zt/7z89NcE77+xPvH++ut5fnBKPT5Fd1sm7//kj9HxwM5rL4CfzhOkCfjJ/1fVEhZbupaz764fpebSfwf/8Oa/9+0/RyKHZKOkWqkyNk8Dm9f6iip/M03lXLxu//nesHngffrpI8cIlLA5Jt3BNEogIVowpvDGG5jKs/8xj3PvVvyLqaCUUPWWNS8+RGrYATez9VfD5AtnlS/jjf/sbcl23kj93Ac1E3LCLkSQZJASmz11k1WNbyHS0cOjT3yCKtOqjCzVrAZrX+wsEQ5zj3q9+ktyKJcQXL5WCXwYiaCZieuQCK/70j1j/D49RHJ9OWooqUsMuoDm9vzihOD7J2r98iBXb7iIen0pqdIVoxlEcm2TNJx5k+f2l65WRp9zw+lW7Ulk0qfcXIRRiWnuWs3rgAYrjU9WpscFAhHWf/DNwSjWHmWsigGad9xcV/GSeFQ/cTevKZYRCXJXETVySUN763jvofNcq/FShgnzp+tREAM0772+gwoqt6xPLVsWk3Xwg09HGso3vwOeLVYvcogugaef9RbA4kOlso31tF6EYV3dBiCQtX+edPaVupTrdQA1agOb1/hYM195CdlnHggzhWjBaupcmAqhSGrDIAmhi7z+D2YKM2M1evsrCWlQBNK/3v/IWbUEncCxuYAE0q/cv3RyacRRGx5kaOp+M3VdzAsdAI8f4y8NVcxewqAJoUu9/dSH4fMzFY0PJ4E81ewIRQtFz8djJxswBmtX7X32TSS0999xRQr56tRQzNOuYPv0Go4dewbXmqta6LJoAmtf7X3FECETtOUZ/+xpvHnyJqKOlKvlA8IGovZXhHx0gf34MzbiqrQ9YFAE0rfe/LgJmvPL1H2PFuNRcVx4s84GovYWJl08x+J3nyLS3VNVlLFILIFjwrFn3flRnrNPcX2aeqAref/PWR3HOCMEwm/srBE+uBY79fs8N1/wnrUALF377Gsf+5ftkOluTYysQgfmAZiPCdIEjX3yG4thkKbeongAWYT1A8vPuLW0r6Ol9HyHEJRHMsQkWEHNY8BV7/zgucsutt3Hvex7CeyGKXFnds3MRISTN/1zW/JsPZJa0cnLnL+m443bWfuIhiuNTmA9zmxwyMO/Rliyiwgtf3sno86+SXdaJxdX9ZfEFF4CIUCxO0dv3IFGmnanJc2Vl34bhXI43z79Qsfcv5Cd578ZHaGlVLo5eLGs61YKRyQqvHz9R1pp/C0ZmSSvHvvosl147w/p/+jCuLYefzCd5gfAHecRM064ZR7Skg6lTb3Dk8//Bm4deSdYGVjn4ALKyr3/B1x6bGZlsOyoOK9e/2MwIXp44rmzDpZnR0tqBU62o9RSBYrFAoTBdXvmlIMcT03TeuYp3/v0HWb5lPVF7CxZ7QjGeDbo4RbMRiFAYneD0/xzktW/upjA6kRy/QINLiyIASGycWXkjb5dPJlkqNY8p0BA8ZpU5s+Rn4aU08FT+1zUznWtmLLm7j67tG+hcv4r2NV24tlwS9DfHuXT8DBePDnL2F0eYPHEOl8uWFoMu3MjiogmgVNw8z5/frc5ndi5pOSovXzQp208V8PkiGjkySzuSpeFAfClPcWwSM0v2BOQyFSeP5bDIi0Jru2Gylrt1Z5p615pNar1ZIobS0nBRIXNL2+yxC1nrr6TmG0NuNhIhzPT7wqwTX+BJpLciFUAtmWe3Ug0UyhyUT2kiLFZDjpay68bY0J5SDYKIYshRxZis9d2k1AhjUhHbn5jjBnigTUqVMEMExParBt2XxL4BnmmWUiVEMEOD7lOC/5VZmJAkEUhbgebHRETNwgTB/0qHh9cNm9lhkviniWDTYwFRzOzw8PC6YYVdHpXvCUL5MzUpDYdhgoDK92CXV4Ac9l0f/CRa4WxHSqNgqDgf/GQO+y6AwvZocPDAiBCeVYmkIZ5vmlIZZkElEiE8Ozh4YAS2RwoPBgDRzFdCmF2tmbYCzYchIiH4vGjmK8lbDwaFHQEG3PDrv34Rwk7VSDGr/tKTlNpi5lUjhbAzifWAgx2hNBV1twESB/elEPwYmlrCJsNQ0RD8WBzclwApxXxmLnJHgAE9N7T3FcyeVklbgabCzJdi+vS5ob2vwECp5f+DJToDDnZZT1//T1D3sIU4BkmnjBsai0WjiOB/Onxi/wdgQGDXbOW+dvhXAetat6XLeX4nIl2WLGGtk4dKp5SHBRGnZnbWO+49e3zfWZKYzzq9awMb4Ck5e3zfmRDiRw0bRdQg7Q4aD/OImmGjIcSPnj2+7ww8dVXw4bo7g3YEtm+Pzgwd2m/mP6XiHKhLh4kbCQugTsU5M/+pM0OH9rN9ezTT71/J28wAbo/gubhn9eYnTPUbgiy14GMkzQnqGrNY1EWGjUoIfzt88sB/zcTyeoffYAp4wMEu3927abM490MRXVlKDN2Nz01ZZAzMi0aRWTht3n9oZOjggZkYvtVJcwhiop4VfRtXRkTfcs49EkIMweLSTolUCLUl2T2rEqlGeO93x8RPnj9x6PTb1fwZ5hi8yyrq7tvyBYF/VHW3hBCTJIiic79WSpWwpK8XpxoRgr9o8K8jJ/Z9Ofnz29f8GcoJmpReoadn03qL9LMgH1d12RA8EOLk76kYFpBS0JNnkag6QvAFsGckDk8PDx98kZKVZ44juRUE6nKzcnvvpg2q+hmQj6i6TmNmR4uVfgxndplZOo5QGaWsfea7FBVVBCEEPw72bAjha2eGDh5Njrtxk38tldZUvXJEqbd366rg/EeD6WMC94nIEkRm15mmM8yVMbsZtvRdmtmYwWGV8AP1bufQ0N5TyQHJCC4VLO2fb1Ot1w4tdq/dtkYJWy1YvxnbEFoEuycdUi4Xiw05gjEtwh5R2R/QvSOv7xm8fEzlgZ/h/wFFryvGVwH8/wAAAABJRU5ErkJggg==",
}


def build_extension_files(app_url: str, sync_token: str, allowed_groups: list) -> dict:
    clean_url = app_url.rstrip("/")
    groups_text = "\n".join([str(g).strip() for g in (allowed_groups or []) if str(g).strip()])

    manifest = {
        "manifest_version": 3,
        "name": "Masar Auto-Sync — Microsoft Teams & WhatsApp Web",
        "version": "4.5.3",
        "description": "Resilient background sync for Microsoft Teams multi-channel courses, Assignments, Calendar, Shared PDFs, WhatsApp Web & chunked diff-publish to Masar Central Catalog.",
        "permissions": ["storage", "activeTab", "scripting", "tabs", "contextMenus", "sidePanel", "notifications"],
        "host_permissions": list(dict.fromkeys([
            "https://teams.microsoft.com/*",
            "https://*.teams.microsoft.com/*",
            "https://teams.cloud.microsoft/*",
            "https://*.cloud.microsoft/*",
            "https://teams.live.com/*",
            "https://*.sharepoint.com/*",
            "https://*.sharepoint-df.com/*",
            "https://assignments.onenote.com/*",
            "https://web.whatsapp.com/*",
            f"{clean_url}/*",
            "http://127.0.0.1:47821/*",
            "http://localhost:47821/*",
            "http://127.0.0.1:3000/*",
            "http://localhost:3000/*",
        ])),
        "optional_host_permissions": ["https://*/*"],
        "background": {"service_worker": "background.js"},
        "side_panel": {"default_path": "popup.html"},
        "action": {
            "default_popup": "popup.html",
            "default_title": "مسار — المزامنة التلقائية",
            "default_icon": {
                "16": "icon16.png",
                "48": "icon48.png",
                "128": "icon128.png",
            },
        },
        "content_scripts": [
            {
                "matches": [
                    "https://teams.microsoft.com/*",
                    "https://*.teams.microsoft.com/*",
                    "https://teams.cloud.microsoft/*",
                    "https://*.cloud.microsoft/*",
                    "https://teams.live.com/*",
                    "https://assignments.onenote.com/*",
                ],
                "js": ["teams-net-hook.js"],
                "world": "MAIN",
                "all_frames": True,
                "run_at": "document_start",
            },
            {
                "matches": [
                    "https://teams.microsoft.com/*",
                    "https://*.teams.microsoft.com/*",
                    "https://teams.cloud.microsoft/*",
                    "https://*.cloud.microsoft/*",
                    "https://teams.live.com/*",
                    "https://*.sharepoint.com/*",
                    "https://*.sharepoint-df.com/*",
                    "https://assignments.onenote.com/*",
                ],
                "js": ["teams-content.js"],
                "all_frames": True,
                "run_at": "document_idle",
            },
            {
                "matches": ["https://web.whatsapp.com/*"],
                "js": ["whatsapp-blob-hook.js"],
                "world": "MAIN",
                "run_at": "document_start",
            },
            {
                "matches": ["https://web.whatsapp.com/*"],
                "js": ["whatsapp-content.js"],
                "run_at": "document_idle",
            },
        ],
        "icons": {
            "16": "icon16.png",
            "48": "icon48.png",
            "128": "icon128.png",
        },
    }

    default_config = {
        "appUrl": clean_url,
        "syncToken": sync_token.strip(),
        "waGroups": groups_text,
        "autoSync": True,
    }

    background_js = r"""// Masar Desktop MV3 Service Worker v4.1 — Resilient Background Runner, Chunked Diff Publish & PDF Retry Queue
importScripts('teams-scanners.js');

const MAX_SYNC_LOG = 30;
const PDF_CONCURRENCY = 1;
const FOLDER_MIN_DELAY_MS = 3000;
const FOLDER_MAX_DELAY_MS = 5000;
const MAX_CRAWL_DEPTH = 8;
const MAX_FOLDERS_PER_COURSE = 120;
const CATALOG_CHUNK_MAX_BYTES = 6 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanDelay = (minMs = FOLDER_MIN_DELAY_MS, maxMs = FOLDER_MAX_DELAY_MS) =>
  sleep(minMs + Math.floor(Math.random() * Math.max(1, maxMs - minMs + 1)));

const BREAKER_COOLDOWN_429_MS = 60000;
const AUTH_REDIRECT_HOST_RE = /^(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)$/i;
const isAuthRedirectUrl = (u) => {
  try {
    const parsed = new URL(String(u || ''));
    return parsed.protocol === 'https:' && AUTH_REDIRECT_HOST_RE.test(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
};
const authOrLimitStatus = (resp) => ((resp && (resp.status === 401 || resp.status === 429)) ? resp.status : 401);

// Shared persisted circuit breaker: immediately pauses crawling/downloads on 401/429 or auth redirect
const TeamsSafetyBreaker = {
  tripped: false,
  status: 0,
  reason: '',
  trippedAt: 0,
  loaded: false,
  async hydrate() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const st = await chrome.storage.local.get(['masarSafetyBreaker']);
      const b = st && st.masarSafetyBreaker;
      if (b && b.tripped) {
        this.tripped = true;
        this.status = Number(b.status || 401);
        this.reason = String(b.reason || '');
        this.trippedAt = Number(b.trippedAt || 0);
      }
    } catch {}
  },
  persist() {
    try {
      void chrome.storage.local.set({
        masarSafetyBreaker: {
          tripped: this.tripped,
          status: this.status,
          reason: this.reason,
          trippedAt: this.trippedAt,
        },
      });
    } catch {}
  },
  reset(force = false) {
    if (!force && this.tripped && this.status === 429) {
      const elapsed = Date.now() - this.trippedAt;
      if (elapsed < BREAKER_COOLDOWN_429_MS) return false;
    }
    this.tripped = false;
    this.status = 0;
    this.reason = '';
    this.trippedAt = 0;
    this.persist();
    return true;
  },
  isTripped() {
    return Boolean(this.tripped);
  },
  trip(status, reason = '') {
    if (this.tripped) return;
    this.tripped = true;
    this.status = (status === 401 || status === 429) ? status : 401;
    this.reason = reason || ('HTTP ' + this.status);
    this.trippedAt = Date.now();
    this.persist();
    void appendSyncLog({
      kind: 'safety',
      title: 'حماية جلسة Teams',
      detail: 'تم الإيقاف المؤقت (' + this.reason + ') لمنع تسجيل الخروج',
    });
  },
};

async function getConfig() {
  const stored = await chrome.storage.local.get([
    'appUrl',
    'catalogUrl',
    'adminPasscode',
    'syncToken',
    'waGroups',
    'autoSync',
    'confirmedCourses',
    'excludedCourses',
    'catalogCourses',
    'catalogPublishMode',
    'sentHashes',
    'sentExtIds',
    'pdfQueueStats',
    'syncLog',
    'remoteWaGroups',
  ]);
  let bundled = {};
  try {
    const resp = await fetch(chrome.runtime.getURL('masar-config.json'));
    bundled = await resp.json();
  } catch {}

  const merged = {
    remoteWaGroups: Array.isArray(stored.remoteWaGroups) ? stored.remoteWaGroups : [],
    appUrl: (stored.appUrl || bundled.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, ''),
    catalogUrl: (stored.catalogUrl || bundled.catalogUrl || '').replace(/\/+$/, ''),
    adminPasscode: stored.adminPasscode || '',
    syncToken: stored.syncToken || bundled.syncToken || '',
    waGroups: stored.waGroups !== undefined ? stored.waGroups : (bundled.waGroups || ''),
    autoSync: stored.autoSync !== undefined ? stored.autoSync : true,
    confirmedCourses: Array.isArray(stored.confirmedCourses) ? stored.confirmedCourses : [],
    excludedCourses: Array.isArray(stored.excludedCourses) ? stored.excludedCourses : [],
    catalogCourses: Array.isArray(stored.catalogCourses) ? stored.catalogCourses : undefined,
    catalogPublishMode: stored.catalogPublishMode === 'draft' ? 'draft' : 'published',
    sentHashes: Array.isArray(stored.sentHashes) ? stored.sentHashes : [],
    sentExtIds: stored.sentExtIds && typeof stored.sentExtIds === 'object' ? stored.sentExtIds : {},
    pdfQueueStats: stored.pdfQueueStats || { downloaded: 0, skipped: 0, failed: 0, pending: 0, failedNames: [] },
    syncLog: Array.isArray(stored.syncLog) ? stored.syncLog : [],
  };

  if (!stored.syncToken && bundled.syncToken) {
    await chrome.storage.local.set({ appUrl: merged.appUrl, syncToken: merged.syncToken, waGroups: merged.waGroups, autoSync: merged.autoSync });
  }
  return merged;
}

async function appendSyncLog(entry) {
  try {
    const st = await chrome.storage.local.get(['syncLog']);
    const list = Array.isArray(st.syncLog) ? st.syncLog : [];
    list.unshift({ ts: new Date().toISOString(), ...entry });
    await chrome.storage.local.set({ syncLog: list.slice(0, MAX_SYNC_LOG) });
  } catch {}
}

let badgeCount = 0;
function updateBadge(text, color = '#5d69e6') {
  try {
    if (chrome.action && chrome.action.setBadgeText) {
      chrome.action.setBadgeText({ text: String(text || '') });
      if (chrome.action.setBadgeBackgroundColor) {
        chrome.action.setBadgeBackgroundColor({ color });
      }
    }
  } catch {}
}

function normCourse(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function normTitleKey(s) {
  return String(s || '')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim();
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return String(h);
}

function isAllowedLocalAppUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    return (
      p.protocol === 'http:' &&
      (p.hostname === '127.0.0.1' || p.hostname === 'localhost') &&
      (p.port === '47821' || p.port === '3000')
    );
  } catch {
    return false;
  }
}

function isAllowedCatalogUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    if (p.protocol === 'https:') return true;
    return isAllowedLocalAppUrl(u);
  } catch {
    return false;
  }
}

function buildSharePointDownloadUrl(rawUrl) {
  const u = String(rawUrl || '').trim();
  if (!u || !u.startsWith('https://')) return u;
  if (/sharepoint\.com/i.test(u) && !/download\.aspx/i.test(u)) {
    try {
      const parsed = new URL(u);
      const mSite = parsed.pathname.match(/^(\/(?:sites|teams)\/[^/]+)/i);
      const sitePath = mSite ? mSite[1] : '';
      if (sitePath && /\.pdf$/i.test(decodeURIComponent(parsed.pathname))) {
        return parsed.origin + sitePath + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(decodeURIComponent(parsed.pathname));
      }
    } catch {}
  }
  return u;
}

function isAllowedTeamsOrSpSenderUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    if (p.protocol !== 'https:') return false;
    const h = p.hostname.toLowerCase();
    return (
      h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')
      || h === 'teams.cloud.microsoft' || h === 'onedrive.cloud.microsoft' || h === 'teams.live.com'
      || h === 'sharepoint.com' || h.endsWith('.sharepoint.com')
      || h === 'sharepoint-df.com' || h.endsWith('.sharepoint-df.com')
    );
  } catch {
    return false;
  }
}

const SP_HOST_RE = /^[a-z0-9-]+\.sharepoint(?:-df)?\.com$/i;
const SP_STOP_WORDS = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course', 'shared', 'documents']);
const SP_WEAK_TOKENS = new Set(['data', 'computer', 'science', 'sciences', 'programming', 'lab', 'labs', 'systems', 'system', 'general', 'project']);
const SP_KQL_OPS_RE = /^(?:and|or|not|near|onear|words|xrank)$/i;

function normalizeSpTenantOrigin(rawUrlOrHost) {
  const s = String(rawUrlOrHost || '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : ('https://' + s));
    if (u.protocol !== 'https:' || u.port !== '' || !SP_HOST_RE.test(u.hostname)) return '';
    return u.origin.replace(/-my(\.sharepoint(?:-df)?\.com)$/i, '$1').replace(/-admin(\.sharepoint(?:-df)?\.com)$/i, '$1');
  } catch {
    return '';
  }
}

async function spWorkerFetchJson(url, { tripOn401 = false, expectedOrigin = '' } = {}) {
  let reqOrigin = '';
  try {
    const u = new URL(String(url || '').trim());
    if (u.protocol !== 'https:' || u.port !== '' || !SP_HOST_RE.test(u.hostname)) return { ok: false, invalidUrl: true };
    if (expectedOrigin && u.origin !== expectedOrigin) return { ok: false, invalidUrl: true };
    reqOrigin = u.origin;
  } catch {
    return { ok: false, invalidUrl: true };
  }
  await TeamsSafetyBreaker.hydrate();
  if (TeamsSafetyBreaker.isTripped()) {
    return { ok: false, circuitBroken: true, status: TeamsSafetyBreaker.status };
  }
  try {
    const resp = await fetch(url, {
      headers: { Accept: 'application/json;odata=verbose' },
      credentials: 'include',
    });
    if (resp.status === 429) {
      TeamsSafetyBreaker.trip(429, 'HTTP 429 (معدل طلبات مرتفع)');
      return { ok: false, circuitBroken: true, status: 429 };
    }
    if (resp.status === 401 || (resp.redirected && isAuthRedirectUrl(resp.url))) {
      if (tripOn401) {
        TeamsSafetyBreaker.trip(401, 'HTTP 401 (انتهاء/رفض الجلسة)');
        return { ok: false, circuitBroken: true, status: 401 };
      }
      return { ok: false, authNeeded: true, status: 401 };
    }
    if (resp.redirected) {
      try {
        if (new URL(String(resp.url || '')).origin !== reqOrigin) {
          return { ok: false, authNeeded: false, crossOriginRedirect: true };
        }
      } catch {
        return { ok: false, crossOriginRedirect: true };
      }
    }
    if (!resp.ok) return { ok: false, status: resp.status };
    const data = await resp.json();
    return { ok: true, data };
  } catch {
    return { ok: false, networkError: true };
  }
}

function parseSpSearchSiteRows(data, expectedOrigin) {
  const table = data && data.d && data.d.query && data.d.query.PrimaryQueryResult
    && data.d.query.PrimaryQueryResult.RelevantResults
    && data.d.query.PrimaryQueryResult.RelevantResults.Table;
  const rows = (table && table.Rows && (table.Rows.results || table.Rows)) || [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const cells = (row && row.Cells && (row.Cells.results || row.Cells)) || [];
    let title = '', path = '';
    for (const c of cells) {
      if (!c || !c.Key) continue;
      if (c.Key === 'Title') title = String(c.Value || '').trim();
      else if (c.Key === 'Path') path = String(c.Value || '').trim();
    }
    if (!path) continue;
    try {
      const u = new URL(path);
      if (u.protocol !== 'https:' || !SP_HOST_RE.test(u.hostname)) continue;
      if (expectedOrigin && u.origin !== expectedOrigin) continue;
      let decPath = u.pathname;
      try { decPath = decodeURIComponent(decPath); } catch {}
      decPath = decPath.replace(/\/+$/, '');
      const m = decPath.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
      if (!m) continue;
      const sitePath = m[1];
      const siteUrl = u.origin + sitePath;
      const key = siteUrl.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ title, siteUrl, sitePath });
    } catch {}
  }
  return out;
}

function spSigTokens(raw) {
  const spaced = String(raw || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ');
  return new Set(spaced.split(/\s+/).filter((t) => t.length >= 3 && !SP_STOP_WORDS.has(t)));
}

function spSiteMatchesCourseStrict(targetName, spTitle, spPath) {
  if (!targetName) return false;
  const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
  const tSlug = String(targetName).toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const pSlug = cleanPath.toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const wSlug = String(spTitle || '').toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  if (tSlug.length >= 3 && ((pSlug.length >= 3 && (tSlug.includes(pSlug) || pSlug.includes(tSlug))) || (wSlug.length >= 3 && (tSlug.includes(wSlug) || wSlug.includes(tSlug))))) return true;
  const tToks = spSigTokens(targetName);
  const sToks = new Set([...spSigTokens(spTitle), ...spSigTokens(cleanPath)]);
  if (!tToks.size || !sToks.size) return false;
  let strongHits = 0, weakHits = 0;
  for (const tk of tToks) {
    const matched = sToks.has(tk) || (tk.length >= 4 && ((pSlug && pSlug.includes(tk)) || (wSlug && wSlug.includes(tk))));
    if (!matched) continue;
    if (SP_WEAK_TOKENS.has(tk)) weakHits++;
    else strongHits++;
  }
  return strongHits >= 1 || weakHits >= 2;
}

function spSiteExactScore(targetName, spTitle, spPath) {
  const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
  const tSlug = String(targetName || '').toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const pSlug = cleanPath.toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const wSlug = String(spTitle || '').toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  if (!tSlug) return 0;
  if (wSlug === tSlug || pSlug === tSlug) return 100;
  const tToks = spSigTokens(targetName);
  const sToks = new Set([...spSigTokens(spTitle), ...spSigTokens(cleanPath)]);
  let hits = 0;
  for (const tk of tToks) {
    const bonus = SP_WEAK_TOKENS.has(tk) ? 1 : 2;
    if (sToks.has(tk)) hits += bonus;
    else if (tk.length >= 4 && ((pSlug && pSlug.includes(tk)) || (wSlug && wSlug.includes(tk)))) hits += 1;
  }
  return hits;
}

function matchCourseToTenantSite(courseName, sites, otherCourseNames = []) {
  if (!courseName || !Array.isArray(sites) || !sites.length) return null;
  const cLow = String(courseName).trim().toLowerCase();
  const others = (Array.isArray(otherCourseNames) ? otherCourseNames : []).filter((o) => o && String(o).trim().toLowerCase() !== cLow);
  let best = null;
  let bestScore = 0;
  for (const s of sites) {
    if (!s || !s.siteUrl) continue;
    if (!spSiteMatchesCourseStrict(courseName, s.title, s.sitePath)) continue;
    const myScore = spSiteExactScore(courseName, s.title, s.sitePath);
    const conflictBetter = others.some((oc) => spSiteMatchesCourseStrict(oc, s.title, s.sitePath) && spSiteExactScore(oc, s.title, s.sitePath) >= myScore);
    if (conflictBetter) continue;
    if (myScore > bestScore) {
      bestScore = myScore;
      best = s;
    }
  }
  return best;
}

async function discoverTenantSpSitesInWorker(tenantOrigin, targetKeywords = '') {
  const origin = normalizeSpTenantOrigin(tenantOrigin);
  if (!origin) return { ok: false, sites: [] };
  const q1 = origin + "/_api/search/query?querytext=" + encodeURIComponent("'contentclass:STS_Site'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=100";
  const r1 = await spWorkerFetchJson(q1, { tripOn401: false, expectedOrigin: origin });
  if (r1.circuitBroken) return { ok: false, circuitBroken: true, circuitStatus: r1.status, sites: [] };
  if (r1.authNeeded) return { ok: false, authNeeded: true, sites: [] };
  const sites = r1.ok ? parseSpSearchSiteRows(r1.data, origin) : [];
  let q2Ok = false;
  if (targetKeywords) {
    const safeTokens = String(targetKeywords).replace(/[^A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 ]+/g, ' ').split(/\s+/).filter((t) => t.length >= 3 && !SP_STOP_WORDS.has(t.toLowerCase()) && !SP_KQL_OPS_RE.test(t)).slice(0, 4);
    if (safeTokens.length > 0) {
      const quoted = safeTokens.map((t) => '"' + t + '"').join(' ');
      const q2 = origin + "/_api/search/query?querytext=" + encodeURIComponent("'(contentclass:STS_Site OR contentclass:STS_Web) " + quoted + "'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=30";
      const r2 = await spWorkerFetchJson(q2, { tripOn401: false, expectedOrigin: origin });
      if (r2.circuitBroken) return { ok: false, circuitBroken: true, circuitStatus: r2.status, sites };
      if (r2.authNeeded) return { ok: false, authNeeded: true, sites };
      if (r2.ok) {
        q2Ok = true;
        const seen = new Set(sites.map((x) => x.siteUrl.toLowerCase()));
        for (const extra of parseSpSearchSiteRows(r2.data, origin)) {
          if (!seen.has(extra.siteUrl.toLowerCase())) {
            seen.add(extra.siteUrl.toLowerCase());
            sites.push(extra);
          }
        }
      }
    }
  }
  return { ok: Boolean(r1.ok || q2Ok), sites };
}

function spOdataEncode(p) {
  return encodeURIComponent(String(p || '').replace(/'/g, "''"));
}

async function crawlSpSiteViaRestInWorker(rawSiteUrl, courseName, siteTitle = '', expectedTenantOrigin = '') {
  let siteUrl = '', sitePath = '', origin = '';
  try {
    const u = new URL(String(rawSiteUrl || '').trim());
    if (u.protocol !== 'https:' || u.port !== '' || !SP_HOST_RE.test(u.hostname)) return null;
    if (/-(?:my|admin)\.sharepoint(?:-df)?\.com$/i.test(u.hostname)) return null;
    if (expectedTenantOrigin && u.origin !== expectedTenantOrigin) return null;
    let decPath = u.pathname;
    try { decPath = decodeURIComponent(decPath); } catch { return null; }
    const m = decPath.replace(/\/+$/, '').match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
    if (!m) return null;
    const spath = m[1];
    if (spath.includes('\\') || /[\x00-\x1f\x7f]/.test(spath) || spath.split('/').some((seg) => seg === '..' || seg === '.')) return null;
    origin = u.origin;
    sitePath = spath;
    siteUrl = origin + sitePath;
  } catch {
    return null;
  }

  const cleanBidi = (s) => String(s || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const junkFileRe = /^(~\$|\.|desktop\.ini$|thumbs\.db$)/i;
  const skipExtRe = /\.(tmp|url|lnk)$/i;
  const detectFileType = (fname) => {
    const ext = (String(fname || '').split('?')[0].split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return 'pdf';
    if (['ppt', 'pptx', 'ppsx'].includes(ext)) return 'ppt';
    if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'word';
    if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'excel';
    if (['mp4', 'mkv', 'mov', 'avi', 'webm'].includes(ext)) return 'video';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
    return 'other';
  };
  const isSafeRelPath = (rawP, confineBase) => {
    const p = String(rawP || '').replace(/\/+$/, '');
    let dec = p;
    try { dec = decodeURIComponent(p); } catch { return false; }
    if (!p || /[\x00-\x1f\x7f\\]/.test(dec) || dec.split('/').some((seg) => seg === '..' || seg === '.')) return false;
    const base = String(confineBase || '').toLowerCase().replace(/\/+$/, '');
    if (!base) return false;
    const pLow = p.toLowerCase();
    return pLow === base || pLow.startsWith(base + '/');
  };
  const asArray = (node) => {
    if (!node) return [];
    if (Array.isArray(node.results)) return node.results;
    return Array.isArray(node) ? node : [];
  };

  let webSucceeded = false;
  let circuitBroken = false;
  let circuitStatus = 0;
  let authNeeded = false;
  const visitedFolders = new Set();
  const seenFilePaths = new Set();
  const seenDiscFolders = new Set();
  const files = [];
  const foldersSet = new Set();
  const discoveredFolders = [];

  const recordDiscFolder = (segs, modAt = '', modBy = '') => {
    const cleanSegs = (segs || []).map((s) => cleanBidi(String(s || '').trim())).filter(Boolean);
    if (!cleanSegs.length) return;
    const fk = cleanSegs.join('/').toLowerCase();
    if (seenDiscFolders.has(fk)) return;
    seenDiscFolders.add(fk);
    discoveredFolders.push({
      folder: cleanSegs.join(' / '),
      path: cleanSegs,
      modifiedAt: String(modAt || ''),
      modifiedBy: String(modBy || ''),
    });
  };

  const fetchSpFolder = async (folderPath, labelPrefix, depth, confineRoot) => {
    if (circuitBroken || authNeeded || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) return false;
    const effConfine = confineRoot || sitePath;
    if (!isSafeRelPath(folderPath, effConfine)) return false;
    const fpKey = String(folderPath || '').toLowerCase().replace(/\/+$/, '');
    if (!fpKey || visitedFolders.has(fpKey)) return false;
    visitedFolders.add(fpKey);
    if (visitedFolders.size > 1) await humanDelay(600, 1000);
    if (depth > 0 && labelPrefix) recordDiscFolder(labelPrefix.split('/'));

    const apiPath = siteUrl + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + spOdataEncode(folderPath) + "')?$expand=Folders,Files,Files/ModifiedBy";
    let resp = await spWorkerFetchJson(apiPath, { tripOn401: webSucceeded, expectedOrigin: origin });
    if (!resp.ok && !resp.circuitBroken && !resp.authNeeded && (resp.status === 400 || resp.status === 404 || resp.status === 501)) {
      const apiLegacy = siteUrl + "/_api/web/GetFolderByServerRelativeUrl('" + spOdataEncode(folderPath) + "')?$expand=Folders,Files,Files/ModifiedBy";
      resp = await spWorkerFetchJson(apiLegacy, { tripOn401: webSucceeded, expectedOrigin: origin });
    }
    if (resp.circuitBroken) { circuitBroken = true; circuitStatus = resp.status || 401; return false; }
    if (resp.authNeeded) { authNeeded = true; return false; }
    if (!resp.ok || !resp.data || !resp.data.d) return false;
    webSucceeded = true;

    const d = resp.data.d;
    const spFiles = asArray(d.Files);
    for (const f of spFiles) {
      if (!f || !f.Name || !f.ServerRelativeUrl) continue;
      const fname = cleanBidi(String(f.Name));
      if (!fname || junkFileRe.test(fname) || skipExtRe.test(fname)) continue;
      const srvUrl = String(f.ServerRelativeUrl);
      if (!isSafeRelPath(srvUrl, effConfine)) continue;
      if (seenFilePaths.has(srvUrl.toLowerCase())) continue;
      seenFilePaths.add(srvUrl.toLowerCase());
      const fSegs = (labelPrefix || 'General').split('/').map((s) => cleanBidi(s.trim())).filter(Boolean);
      const restValueUrl = siteUrl + "/_api/web/GetFileByServerRelativePath(decodedurl='" + spOdataEncode(srvUrl) + "')/$value";
      const dlUrl = siteUrl + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(srvUrl);
      const viewUrl = origin + srvUrl.split('/').map((seg) => encodeURIComponent(seg)).join('/');
      files.push({
        name: fname.slice(0, 160),
        folder: fSegs.join(' / ') || 'General',
        folderPath: fSegs.length ? fSegs : ['General'],
        fileType: detectFileType(fname),
        courseGuess: courseName || siteTitle || '',
        restValueUrl,
        downloadUrl: dlUrl,
        viewUrl,
        sizeBytes: Number(f.Length || 0),
        modifiedBy: (f.ModifiedBy && f.ModifiedBy.Title) ? String(f.ModifiedBy.Title) : '',
        modifiedAt: f.TimeLastModified ? String(f.TimeLastModified).slice(0, 10) : '',
        previewBase64: '',
        previewMime: '',
      });
    }

    const spFolders = asArray(d.Folders);
    for (const sub of spFolders) {
      if (circuitBroken || authNeeded || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) break;
      if (!sub || !sub.Name) continue;
      const sname = cleanBidi(String(sub.Name));
      if (!sname || sname === 'Forms' || sname.startsWith('_') || sname.startsWith('.')) continue;
      if (depth === 0 || (depth === 1 && /^general$/i.test(labelPrefix))) foldersSet.add(sname);
      const basePrefix = labelPrefix ? labelPrefix : (/^(class materials|مواد الفئة)$/i.test(sname) ? 'General' : '');
      const nextLabel = basePrefix ? (basePrefix + ' / ' + sname) : sname;
      recordDiscFolder(nextLabel.split('/'), sub.TimeLastModified ? String(sub.TimeLastModified).slice(0, 10) : '', '');
      if (depth < MAX_CRAWL_DEPTH && sub.ServerRelativeUrl) {
        const confinePrefix = String(effConfine).toLowerCase().replace(/\/+$/, '');
        if (!String(sub.ServerRelativeUrl).toLowerCase().startsWith(confinePrefix + '/')) continue;
        await fetchSpFolder(sub.ServerRelativeUrl, nextLabel, depth + 1, effConfine);
      }
    }
    return true;
  };

  try {
    const libRoot = sitePath + '/Shared Documents';
    await fetchSpFolder(libRoot, '', 0, libRoot);
    if (!circuitBroken && !authNeeded && files.length === 0) {
      await fetchSpFolder(libRoot + '/General', 'General', 1, libRoot);
    }

    let cmLibCrawled = false;
    if (!circuitBroken && !authNeeded) {
      const listsApi = siteUrl + "/_api/web/lists?$filter=" + encodeURIComponent("BaseTemplate eq 101 and Hidden eq false") + "&$select=Title,RootFolder/ServerRelativeUrl&$expand=RootFolder";
      const lResp = await spWorkerFetchJson(listsApi, { tripOn401: webSucceeded, expectedOrigin: origin });
      if (lResp.circuitBroken) { circuitBroken = true; circuitStatus = lResp.status || 401; }
      else if (lResp.authNeeded && !webSucceeded) { authNeeded = true; }
      else if (lResp.ok && lResp.data && lResp.data.d) {
        webSucceeded = true;
        const lArr = asArray(lResp.data.d);
        for (const lst of lArr) {
          if (circuitBroken || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) break;
          const lTitle = cleanBidi(String((lst && lst.Title) || ''));
          const lRoot = (lst && lst.RootFolder && lst.RootFolder.ServerRelativeUrl) ? String(lst.RootFolder.ServerRelativeUrl).replace(/\/+$/, '') : '';
          if (!lRoot) continue;
          const isSystemLib = /^(documents|shared documents|المستندات|site assets|style library|form templates|site pages|preservation hold library|drop off library|microfeed|content and structure reports)$/i.test(lTitle)
            || /\/(shared documents|siteassets|style library|formservertemplates|sitepages|preservationholdlibrary)$/i.test(lRoot);
          if (isSystemLib || !isSafeRelPath(lRoot, sitePath) || !lRoot.toLowerCase().startsWith(sitePath.toLowerCase() + '/')) continue;
          if (visitedFolders.has(lRoot.toLowerCase())) continue;
          const isClassMaterials = /^(class materials|مواد الفئة)$/i.test(lTitle) || /\/class materials$/i.test(lRoot);
          await humanDelay(600, 1000);
          const targetLabel = isClassMaterials ? 'General / Class Materials' : ('General / ' + (lTitle || lRoot.split('/').pop()));
          const okCm = await fetchSpFolder(lRoot, targetLabel, 1, lRoot);
          if (okCm && isClassMaterials) cmLibCrawled = true;
        }
      }
    }
    if (!circuitBroken && !authNeeded && !cmLibCrawled) {
      for (const cand of [
        { path: sitePath + '/Class Materials', confine: sitePath + '/Class Materials' },
        { path: libRoot + '/General/Class Materials', confine: libRoot },
        { path: libRoot + '/Class Materials', confine: libRoot },
      ]) {
        if (circuitBroken || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) break;
        if (visitedFolders.has(cand.path.toLowerCase())) continue;
        const okCm = await fetchSpFolder(cand.path, 'General / Class Materials', 1, cand.confine);
        if (okCm) break;
      }
    }
  } catch {}

  return {
    usedRest: webSucceeded,
    circuitBroken,
    circuitStatus,
    authNeeded,
    siteUrl,
    sharePointFrameId: null,
    activeCourse: courseName || siteTitle || '',
    channelUrl: siteUrl,
    files,
    folders: Array.from(foldersSet),
    folderEntries: discoveredFolders,
    discoveredFolders,
  };
}

const autoDeepSharedCooldown = new Map();
let autoDeepSharedBusy = false;

function isAllowedPdfFetchUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    if (p.protocol !== 'https:') return false;
    const h = p.hostname.toLowerCase();
    return (
      h === 'sharepoint.com' || h.endsWith('.sharepoint.com')
      || h === 'sharepoint-df.com' || h.endsWith('.sharepoint-df.com')
      || h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')
      || h === 'teams.cloud.microsoft' || h === 'onedrive.cloud.microsoft' || h === 'teams.live.com'
      || h === 'assignments.onenote.com'
      || h === 'drive.google.com' || h === 'docs.google.com' || h.endsWith('.googleusercontent.com')
      || h === 'onedrive.live.com' || h === '1drv.ms'
    );
  } catch {
    return false;
  }
}

async function fetchPdfBytesDirect(rawUrl, maxBytes = 26214400) {
  if (!isAllowedPdfFetchUrl(rawUrl)) return { ok: false };
  const candidates = [];
  const dl = buildSharePointDownloadUrl(rawUrl);
  if (dl && dl !== rawUrl && isAllowedPdfFetchUrl(dl)) candidates.push(dl);
  candidates.push(rawUrl);
  for (const cand of candidates) {
    if (TeamsSafetyBreaker.isTripped()) {
      return { ok: false, circuitBroken: true, status: TeamsSafetyBreaker.status };
    }
    try {
      const resp = await fetch(cand, { credentials: 'include' });
      if (resp.status === 401 || resp.status === 429 || (resp.redirected && isAuthRedirectUrl(resp.url))) {
        const st = authOrLimitStatus(resp);
        TeamsSafetyBreaker.trip(st, st === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
        return { ok: false, circuitBroken: true, status: st };
      }
      if (!resp.ok) continue;
      const clLen = Number(resp.headers.get('content-length') || 0);
      if (clLen > maxBytes) continue;
      const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) continue;
      const blob = await resp.blob();
      if (!blob || blob.size < 400 || blob.size > maxBytes) continue;
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      if (!isPdfMagic) continue;
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return { ok: true, base64Data: btoa(bin), mimeType: 'application/pdf', sizeBytes: blob.size };
    } catch {}
  }
  return { ok: false };
}

async function fetchAttachmentPreviewB64(rawUrl, fileName) {
  const u = String(rawUrl || '').trim();
  const nm = String(fileName || '').trim();
  if (!isAllowedPdfFetchUrl(u)) return null;
  const looksPreviewable = /\.(pdf|png|jpe?g|webp)(\?|$|#)/i.test(nm)
    || /\.(pdf|png|jpe?g|webp)(\?|$|#)/i.test(u)
    || /sharepoint\.com/i.test(u);
  if (!looksPreviewable) return null;

  const candidates = [];
  const dl = buildSharePointDownloadUrl(u);
  if (dl && dl !== u) candidates.push(dl);
  candidates.push(u);

  for (const cand of candidates) {
    if (TeamsSafetyBreaker.isTripped()) {
      return { ok: false, circuitBroken: true, status: TeamsSafetyBreaker.status };
    }
    try {
      const resp = await fetch(cand, { credentials: 'include' });
      if (resp.status === 401 || resp.status === 429 || (resp.redirected && isAuthRedirectUrl(resp.url))) {
        const st = authOrLimitStatus(resp);
        TeamsSafetyBreaker.trip(st, st === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
        return { ok: false, circuitBroken: true, status: st };
      }
      if (!resp.ok) continue;
      const clLen = Number(resp.headers.get('content-length') || 0);
      if (clLen > 10500000) continue;
      const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) continue;
      const blob = await resp.blob();
      if (!blob || blob.size < 400 || blob.size > 10500000) continue;
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      const isImg = ctype.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(nm || cand);
      if (!isPdfMagic && !isImg) continue;
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return { base64Data: btoa(bin), mimeType: isPdfMagic ? 'application/pdf' : (ctype || 'image/jpeg') };
    } catch {}
  }
  return null;
}

// =========================================================
// BACKGROUND PDF DOWNLOAD QUEUE (CONCURRENCY = 1, HUMAN-PACED + CIRCUIT BREAKER)
// =========================================================
const PdfDownloadQueue = {
  items: [],
  failedJobs: [],
  active: 0,
  stats: { downloaded: 0, skipped: 0, failed: 0, pending: 0, failedNames: [] },
  seenKeys: new Set(),

  syncFailedNames() {
    this.stats.failed = this.failedJobs.length;
    this.stats.failedNames = this.failedJobs.slice(0, 10).map((j) => j.name || 'PDF');
  },

  recordFailure(job) {
    const key = String(job.restValueUrl || job.url || job.name || '').toLowerCase();
    if (key) this.seenKeys.delete(key);
    const exists = this.failedJobs.some((f) => String(f.restValueUrl || f.url || f.name || '').toLowerCase() === key);
    if (!exists) {
      this.failedJobs.unshift({
        name: job.name || 'document.pdf',
        url: job.url || '',
        restValueUrl: job.restValueUrl || '',
        course: job.course || 'General',
        taskId: job.taskId || '',
        tabId: job.tabId || null,
        frameId: typeof job.frameId === 'number' ? job.frameId : null,
      });
      this.failedJobs = this.failedJobs.slice(0, 30);
    }
    this.syncFailedNames();
  },

  async retryFailed() {
    await TeamsSafetyBreaker.hydrate();
    if (!this.failedJobs.length) return { ok: true, retried: 0 };
    if (!TeamsSafetyBreaker.reset(false)) {
      return { ok: false, retried: 0, error: 'فترة تهدئة نشطة بعد HTTP 429 — انتظر دقيقة ثم أعد المحاولة.' };
    }
    const toRetry = [...this.failedJobs];
    this.failedJobs = [];
    this.syncFailedNames();
    let added = 0;
    for (const job of toRetry) {
      const k = String(job.restValueUrl || job.url || job.name || '').toLowerCase();
      if (k) this.seenKeys.delete(k);
      this.items.push(job);
      added++;
    }
    this.stats.pending = this.items.length + this.active;
    await this.persistStats();
    this.pump();
    return { ok: true, retried: added };
  },

  async enqueue(candidates, tabId = null, defaultFrameId = null, forceRetry = false) {
    const cfg = await getConfig();
    if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) return { ok: false, enqueued: 0 };
    const clean = (Array.isArray(candidates) ? candidates : []).filter((c) => {
      if (!c) return false;
      const hasValidUrl = isAllowedPdfFetchUrl(c.url) || isAllowedPdfFetchUrl(c.restValueUrl);
      if (!hasValidUrl) return false;
      const nm = String(c.name || '').toLowerCase();
      const u = String(c.url || c.restValueUrl || '').toLowerCase();
      return nm.endsWith('.pdf') || u.includes('.pdf') || u.includes('download.aspx') || u.includes('/$value');
    });
    if (!clean.length) return { ok: true, enqueued: 0 };

    let missing = clean;
    try {
      const resp = await fetch(cfg.appUrl + '/api/sync/files/missing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
        body: JSON.stringify({ files: clean }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.autoDownloadPdfs === false) return { ok: true, enqueued: 0, disabled: true };
        missing = Array.isArray(data.missing) ? data.missing : [];
      }
    } catch {}

    let added = 0;
    for (const m of missing) {
      const k = String(m.restValueUrl || m.url || m.name || '').toLowerCase();
      if (!k) continue;
      if (forceRetry) this.seenKeys.delete(k);
      if (this.seenKeys.has(k)) { this.stats.skipped++; continue; }
      this.seenKeys.add(k);
      const targetFrameId = typeof m.sharePointFrameId === 'number' ? m.sharePointFrameId : defaultFrameId;
      this.items.push({ ...m, tabId, frameId: targetFrameId });
      added++;
    }
    this.stats.pending = this.items.length + this.active;
    await this.persistStats();
    this.pump();
    return { ok: true, enqueued: added };
  },

  async persistStats() {
    this.syncFailedNames();
    try { await chrome.storage.local.set({ pdfQueueStats: { ...this.stats } }); } catch {}
  },

  pump() {
    if (TeamsSafetyBreaker.isTripped()) {
      this.stats.pending = this.items.length + this.active;
      void this.persistStats();
      return;
    }
    while (this.active < PDF_CONCURRENCY && this.items.length > 0 && !TeamsSafetyBreaker.isTripped()) {
      const job = this.items.shift();
      this.active++;
      this.stats.pending = this.items.length + this.active;
      this.runOne(job).finally(async () => {
        if (this.items.length > 0 && !TeamsSafetyBreaker.isTripped()) {
          await humanDelay(FOLDER_MIN_DELAY_MS, FOLDER_MAX_DELAY_MS);
        }
        this.active--;
        this.stats.pending = this.items.length + this.active;
        void this.persistStats();
        if (this.items.length > 0 && !TeamsSafetyBreaker.isTripped()) this.pump();
      });
    }
  },

  async runOne(job) {
    if (TeamsSafetyBreaker.isTripped()) { this.recordFailure(job); return; }
    const cfg = await getConfig();
    if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) { this.recordFailure(job); return; }
    let fetched = null;
    if (job.tabId) {
      try {
        const sendOpts = (typeof job.frameId === 'number' && job.frameId >= 0) ? { frameId: job.frameId } : undefined;
        fetched = await new Promise((resolve) => {
          const payload = {
            type: 'MASAR_FETCH_PDF_BYTES',
            url: job.url || '',
            restValueUrl: job.restValueUrl || '',
            fileName: job.name || 'document.pdf',
          };
          const cb = (r) => {
            if (chrome.runtime.lastError) resolve(null);
            else resolve(r || null);
          };
          if (sendOpts) chrome.tabs.sendMessage(job.tabId, payload, sendOpts, cb);
          else chrome.tabs.sendMessage(job.tabId, payload, cb);
        });
      } catch {}
    }
    if (fetched && fetched.circuitBroken) {
      TeamsSafetyBreaker.trip(fetched.status || 401, fetched.status === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
      this.recordFailure(job);
      return;
    }
    if (!fetched || !fetched.ok || !fetched.base64Data) {
      fetched = await fetchPdfBytesDirect(job.restValueUrl || job.url, 26214400);
    }
    if (fetched && fetched.circuitBroken) {
      TeamsSafetyBreaker.trip(fetched.status || 401, fetched.status === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
      this.recordFailure(job);
      return;
    }
    if (!fetched || !fetched.ok || !fetched.base64Data) {
      this.recordFailure(job);
      await appendSyncLog({ kind: 'pdf_skip', title: job.name || 'PDF', detail: 'تعذر تحميل الملف بالجلسة الحالية' });
      return;
    }
    try {
      const up = await fetch(cfg.appUrl + '/api/sync/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
        body: JSON.stringify({
          fileName: job.name || 'document.pdf',
          courseName: job.course || 'General',
          taskId: job.taskId || '',
          sourceUrl: job.url || '',
          sourceType: 'teams',
          base64Data: fetched.base64Data,
        }),
      });
      const data = await up.json().catch(() => ({}));
      if (up.ok && data.ok) {
        this.stats.downloaded++;
        const k = String(job.restValueUrl || job.url || job.name || '').toLowerCase();
        this.failedJobs = this.failedJobs.filter((f) => String(f.restValueUrl || f.url || f.name || '').toLowerCase() !== k);
        this.syncFailedNames();
        await appendSyncLog({
          kind: 'pdf_ok',
          title: job.name || 'PDF',
          detail: data.scheduleQueued ? 'تم حفظه واكتشاف جدول امتحانات!' : ('تم حفظه (' + (data.pageCount || 0) + ' ص)'),
        });
      } else {
        this.recordFailure(job);
      }
    } catch {
      this.recordFailure(job);
    }
  },
};

// =========================================================
// CORE PUSH SYNC ENGINE (SHARED BY CONTENT SCRIPTS & BACKGROUND RUNNER)
// =========================================================
async function executePushSync(msg, sender) {
  if (typeof sender !== 'undefined' && sender && sender.id && sender.id !== chrome.runtime.id) {
    return { ok: false, error: 'مرسل غير موثوق.' };
  }
  const cfg = await getConfig();
  if (!isAllowedLocalAppUrl(cfg.appUrl)) {
    return { ok: false, error: 'رابط خادم مسار غير مسموح به — تحقق من إعدادات الإضافة.' };
  }
  const incomingSourceType = msg.sourceType || 'teams';
  if (incomingSourceType === 'teams') {
    const senderUrl = String((sender && sender.url) || '').toLowerCase();
    const fromInternal = !sender || !sender.tab;
    const isAllowedTeamsSender = /^https:\/\/(?:[a-z0-9-]+\.)*(?:teams\.microsoft\.com|teams\.cloud\.microsoft|onedrive\.cloud\.microsoft|teams\.live\.com|sharepoint(?:-df)?\.com|assignments\.onenote\.com)(?:\/|$)/.test(senderUrl);
    if (!fromInternal && !isAllowedTeamsSender) {
      return { ok: false, error: 'مصدر غير مصرح به لبيانات Teams.' };
    }
  }
  if (incomingSourceType === 'whatsapp') {
    const senderUrl = String((sender && sender.url) || '');
    const fromInternal = !sender || !sender.tab;
    if (!fromInternal && !senderUrl.startsWith('https://web.whatsapp.com/')) {
      return { ok: false, error: 'مصدر غير مصرح به لرسائل واتساب.' };
    }
    const localWa = String(cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const allowedWa = Array.from(new Set([...localWa, ...(cfg.remoteWaGroups || [])])).map((g) => String(g).toLowerCase()).filter(Boolean);
    const grpName = String(msg.activeCourse || msg.sourceName || '').trim().toLowerCase();
    const isManualGroupSync = Boolean(msg.manualGroupSync && grpName && senderUrl.startsWith('https://web.whatsapp.com/'));
    if (!fromInternal && !isManualGroupSync && (!grpName || allowedWa.length === 0 || !allowedWa.some((g) => grpName.includes(g)))) {
      return { ok: true, accepted: 0, skipped: true };
    }
  }
  const excluded = new Set((cfg.excludedCourses || []).map(normCourse).filter(Boolean));
  const isExcluded = (name) => {
    const n = normCourse(name);
    return Boolean(n && excluded.has(n));
  };
  const sentSet = new Set(cfg.sentHashes || []);
  const sentExt = { ...(cfg.sentExtIds || {}) };
  const activeCourse = typeof msg.activeCourse === 'string' ? msg.activeCourse.trim() : '';

  if (activeCourse && isExcluded(activeCourse) && (msg.sourceType || 'teams') === 'teams') {
    return { ok: true, accepted: 0, addedCount: 0, updatedCount: 0, duplicateCount: 0, coursesAccepted: 0, skipped: true, skippedExcluded: true };
  }

  const rawCourses = Array.isArray(msg.courses) ? msg.courses : [];
  const filteredCourses = rawCourses.filter((c) => !isExcluded(c));
  const newCourses = msg.force
    ? filteredCourses
    : filteredCourses.filter((c) => !sentSet.has('crs:' + simpleHash(normCourse(c))));

  const rawItems = Array.isArray(msg.items) ? msg.items : [];
  const filteredItems = rawItems.filter((it) => {
    const guess = String(it.courseGuess || activeCourse || '');
    if (guess && isExcluded(guess)) return false;
    if (msg.force || it.manualClip) return true;
    const extId = String(it.externalMessageId || '').trim();
    const modAt = String(it.lastModifiedAt || '').trim();
    if (extId) {
      if (sentExt[extId] && (!modAt || sentExt[extId] === modAt)) return false;
      return true;
    }
    const fp = 'itm:' + simpleHash((it.rawText || '') + '|' + Boolean(it.completedHint));
    return !sentSet.has(fp);
  });

  const rawStructured = Array.isArray(msg.structuredItems) ? msg.structuredItems : [];
  const filteredStructured = rawStructured.filter((it) => {
    if (!it || !it.title) return false;
    const guess = String(it.courseGuess || activeCourse || '');
    if (guess && isExcluded(guess)) return false;
    if (msg.force || it.manualClip) return true;
    const extId = String(it.externalMessageId || '').trim();
    const modAt = String(it.lastModifiedAt || '').trim();
    if (extId && sentExt[extId] && (!modAt || sentExt[extId] === modAt)) return false;
    return true;
  });

  const rawSharedFiles = Array.isArray(msg.sharedFiles) ? msg.sharedFiles : [];
  const filteredSharedFiles = rawSharedFiles.filter((sf) => {
    if (!sf || !sf.name) return false;
    const guess = String(sf.courseGuess || activeCourse || '');
    if (guess && isExcluded(guess)) return false;
    if (msg.force) return true;
    const fp = 'sf:' + simpleHash(normCourse(guess) + '|' + (sf.folder || '') + '|' + sf.name + '|' + (sf.downloadUrl || ''));
    return !sentSet.has(fp);
  });
  const sanitizeCtrlBidi = (v, maxLen) => String(v || '').replace(/[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, maxLen);
  const filteredSharedFolders = (Array.isArray(msg.sharedFolders) ? msg.sharedFolders.slice(0, 300) : [])
    .filter((f) => f && typeof f === 'object')
    .map((f) => {
      const rawPath = Array.isArray(f.path) ? f.path : (Array.isArray(f.folderPath) ? f.folderPath : String(f.folder || '').split('/'));
      const cleanPath = rawPath.map((s) => sanitizeCtrlBidi(s, 80)).filter((s) => s && s !== '.' && s !== '..').slice(0, 8);
      return cleanPath.length ? {
        folder: cleanPath.join(' / ').slice(0, 300),
        path: cleanPath,
        modifiedAt: sanitizeCtrlBidi(f.modifiedAt, 80),
        modifiedBy: sanitizeCtrlBidi(f.modifiedBy, 120),
      } : null;
    })
    .filter(Boolean);

  const pageText = typeof msg.pageText === 'string' ? msg.pageText.trim() : '';
  const pageLinks = Array.isArray(msg.pageLinks) ? msg.pageLinks : [];
  const pageHash = pageText ? 'pg:' + simpleHash(activeCourse + '|' + pageText.slice(0, 4000)) : '';
  const shouldSendPageText = Boolean(pageText.length >= 20 && (msg.force || !sentSet.has(pageHash)));

  const rawChatMsgs = Array.isArray(msg.chatMessages) ? msg.chatMessages.slice(-200) : [];
  const sanitizedChatMsgs = (incomingSourceType === 'whatsapp' ? rawChatMsgs : [])
    .filter((cm) => cm && typeof cm === 'object' && (cm.text || cm.externalMessageId || (Array.isArray(cm.attachments) && cm.attachments.length)))
    .map((cm) => ({
      externalMessageId: String(cm.externalMessageId || '').slice(0, 160),
      direction: cm.direction === 'out' ? 'out' : 'in',
      status: cm.direction === 'out' && ['sent', 'delivered', 'read'].includes(String(cm.status || '')) ? String(cm.status) : (cm.direction === 'out' ? 'delivered' : ''),
      sender: String(cm.sender || '').slice(0, 80),
      senderColor: String(cm.senderColor || '').slice(0, 40),
      preMeta: String(cm.preMeta || '').slice(0, 160),
      timestamp: String(cm.timestamp || '').slice(0, 60),
      dateDivider: String(cm.dateDivider || '').slice(0, 48),
      text: String(cm.text || '').slice(0, 2500),
      quotedSender: String(cm.quotedSender || '').slice(0, 80),
      quotedText: String(cm.quotedText || '').slice(0, 300),
      attachments: Array.isArray(cm.attachments)
        ? cm.attachments.slice(0, 8).filter((a) => a && typeof a === 'object').map((a) => ({
            name: String(a.name || 'مرفق').slice(0, 140),
            originalUrl: String(a.originalUrl || a.url || '').startsWith('https://') ? String(a.originalUrl || a.url).slice(0, 600) : '',
            kind: String(a.kind || '').slice(0, 24),
          }))
        : [],
    }));

  if (newCourses.length === 0 && filteredItems.length === 0 && filteredStructured.length === 0 && filteredSharedFiles.length === 0 && filteredSharedFolders.length === 0 && sanitizedChatMsgs.length === 0 && !shouldSendPageText) {
    return { ok: true, accepted: 0, addedCount: 0, updatedCount: 0, duplicateCount: 0, coursesAccepted: 0, skipped: true };
  }

  if ((msg.sourceType || 'teams') === 'teams' && filteredItems.length > 0) {
    let enrichLeft = 6;
    let totalPvB64 = 0;
    const MAX_TOTAL_B64 = 12000000;
    for (const it of filteredItems) {
      if (enrichLeft <= 0 || totalPvB64 >= MAX_TOTAL_B64) break;
      const metas = Array.isArray(it.attachmentMeta) ? it.attachmentMeta.map((m) => ({ ...m })) : [];
      for (const m of metas) {
        if (enrichLeft <= 0 || totalPvB64 >= MAX_TOTAL_B64) break;
        if (!m || m.base64Data || !m.url) continue;
        const pv = await fetchAttachmentPreviewB64(m.url, m.name);
        if (pv && pv.circuitBroken) break;
        if (pv && pv.base64Data && (totalPvB64 + pv.base64Data.length) <= MAX_TOTAL_B64) {
          m.base64Data = pv.base64Data;
          m.mimeType = pv.mimeType;
          totalPvB64 += pv.base64Data.length;
          enrichLeft--;
        }
      }
      if (metas.length > 0) it.attachmentMeta = metas;
    }
  }

  const syncPayload = {
    sourceType: msg.sourceType || 'teams',
    sourceName: msg.sourceName || activeCourse || (msg.sourceType === 'whatsapp' ? 'WhatsApp Web' : 'Microsoft Teams'),
    activeCourse,
    channelUrl: typeof msg.channelUrl === 'string' ? msg.channelUrl : '',
    confirmedCoursesOnly: Boolean(msg.confirmedCoursesOnly),
    courses: newCourses,
    items: filteredItems,
    structuredItems: filteredStructured,
    sharedFiles: filteredSharedFiles,
    sharedFolders: filteredSharedFolders,
    chatMessages: sanitizedChatMsgs,
    groupSubtitle: incomingSourceType === 'whatsapp' && typeof msg.groupSubtitle === 'string' ? msg.groupSubtitle.slice(0, 120) : '',
    membersCount: incomingSourceType === 'whatsapp' ? Math.max(0, Math.min(100000, parseInt(msg.membersCount || 0, 10) || 0)) : 0,
    pageText: shouldSendPageText ? pageText : '',
    pageLinks,
    timeZone: (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || 'Africa/Cairo',
  };

  try {
    const resp = await fetch(cfg.appUrl + '/api/sync/ingest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cfg.syncToken,
      },
      body: JSON.stringify(syncPayload),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, error: data.error || ('خطأ من مسار (' + resp.status + ')') };
    }

    const latestSt = await chrome.storage.local.get(['sentHashes', 'sentExtIds']);
    const mergedSentSet = new Set([...(Array.isArray(latestSt.sentHashes) ? latestSt.sentHashes : []), ...sentSet]);
    const mergedSentExt = { ...(latestSt.sentExtIds && typeof latestSt.sentExtIds === 'object' ? latestSt.sentExtIds : {}), ...sentExt };
    for (const c of newCourses) mergedSentSet.add('crs:' + simpleHash(normCourse(c)));
    for (const it of filteredItems) {
      const extId = String(it.externalMessageId || '').trim();
      if (extId) mergedSentExt[extId] = String(it.lastModifiedAt || '1');
      mergedSentSet.add('itm:' + simpleHash((it.rawText || '') + '|' + Boolean(it.completedHint)));
    }
    for (const sit of filteredStructured) {
      const extId = String(sit.externalMessageId || '').trim();
      if (extId) mergedSentExt[extId] = String(sit.lastModifiedAt || '1');
    }
    for (const sf of filteredSharedFiles) {
      const guess = normCourse(sf.courseGuess || activeCourse || '');
      mergedSentSet.add('sf:' + simpleHash(guess + '|' + (sf.folder || '') + '|' + sf.name + '|' + (sf.downloadUrl || '')));
    }
    if (shouldSendPageText && pageHash) mergedSentSet.add(pageHash);

    const extEntries = Object.entries(mergedSentExt).slice(-2000);
    await chrome.storage.local.set({
      sentHashes: Array.from(mergedSentSet).slice(-4000),
      sentExtIds: Object.fromEntries(extEntries),
      lastSyncAt: new Date().toISOString(),
    });

    const addedNow = Number(data.addedCount || 0) + Number(data.updatedCount || 0);
    if (addedNow > 0 || Number(data.reviewQueuedCount || 0) > 0) {
      badgeCount += addedNow;
      const badgeTxt = Number(data.reviewQueuedCount || 0) > 0 ? (badgeCount + '!') : String(badgeCount);
      updateBadge(badgeTxt, Number(data.reviewQueuedCount || 0) > 0 ? '#d97706' : '#197a5a');
      await appendSyncLog({
        kind: 'sync',
        title: syncPayload.sourceName,
        detail: '+' + (data.addedCount || 0) + ' جديد · ' + (data.updatedCount || 0) + ' محدّث' + (data.reviewQueuedCount ? (' · ' + data.reviewQueuedCount + ' مراجعة') : ''),
      });
    }

    if (cfg.autoDownloadPdfs !== false) {
      const pdfCands = [];
      for (const sf of filteredSharedFiles) {
        if (sf && /\.pdf$/i.test(sf.name || '') && (sf.restValueUrl || sf.downloadUrl || sf.viewUrl)) {
          pdfCands.push({
            name: sf.name,
            url: sf.downloadUrl || sf.viewUrl || sf.restValueUrl,
            restValueUrl: sf.restValueUrl || '',
            course: sf.courseGuess || activeCourse || 'General',
            sharePointFrameId: typeof sf.sharePointFrameId === 'number' ? sf.sharePointFrameId : msg.sharePointFrameId,
          });
        }
      }
      for (const it of [...filteredItems, ...filteredStructured]) {
        for (const m of (it.attachmentMeta || [])) {
          if (m && !m.base64Data && m.url && (/\.pdf/i.test(m.name || '') || /\.pdf/i.test(m.url))) {
            pdfCands.push({ name: m.name || 'document.pdf', url: m.url, course: it.courseGuess || activeCourse || 'General' });
          }
        }
      }
      if (pdfCands.length > 0) {
        const targetTabId = (typeof msg.sourceTabId === 'number' ? msg.sourceTabId : null) || (sender && sender.tab && sender.tab.id) || null;
        const targetFrameId = typeof msg.sharePointFrameId === 'number' ? msg.sharePointFrameId : ((sender && typeof sender.frameId === 'number') ? sender.frameId : null);
        void PdfDownloadQueue.enqueue(pdfCands, targetTabId, targetFrameId, Boolean(msg.force));
      }
    }

    return {
      ok: true,
      via: 'desktop',
      accepted: data.accepted || 0,
      addedCount: data.addedCount || 0,
      updatedCount: data.updatedCount || 0,
      duplicateCount: data.duplicateCount || 0,
      chatAddedCount: data.chatAddedCount || 0,
      chatDuplicateCount: data.chatDuplicateCount || 0,
      reviewQueuedCount: data.reviewQueuedCount || 0,
      duplicateTitles: Array.isArray(data.duplicateTitles) ? data.duplicateTitles : [],
      coursesAccepted: data.coursesAccepted || 0,
    };
  } catch {
    return {
      ok: false,
      error: 'برنامج مسار غير شغال حالياً — افتح Masar.exe ثم أعد المحاولة.',
    };
  }
}

// =========================================================
// CATALOG DIFF + CHUNKED COURSE-BY-COURSE PUBLISH HELPERS
// =========================================================
function computeCatalogDiffLocal(scrapedCourses, existingCatalogCourses) {
  const existingList = Array.isArray(existingCatalogCourses) ? existingCatalogCourses : [];
  const courses = [];
  let totalNewCourses = 0;
  let totalNewFiles = 0;
  let totalNewPdfs = 0;
  let totalAlreadySynced = 0;

  for (const sc of scrapedCourses || []) {
    if (!sc || !sc.name) continue;
    const scNameNorm = normTitleKey(sc.name);
    const scChanNorm = normTitleKey(sc.teamsChannel || sc.name);

    const matched = existingList.find((ec) => {
      const ecName = normTitleKey(ec.name || '');
      const ecChan = normTitleKey(ec.teamsChannel || '');
      const ecCode = normTitleKey(ec.code || '');
      return (
        (ecName && (ecName === scNameNorm || ecName.includes(scNameNorm) || scNameNorm.includes(ecName))) ||
        (ecChan && (ecChan === scChanNorm || ecChan === scNameNorm)) ||
        (ecCode && ecCode.length >= 3 && scNameNorm.includes(ecCode))
      );
    });

    const existingTitles = new Set();
    const existingFileNames = new Set();
    if (matched && Array.isArray(matched.lectures)) {
      for (const lec of matched.lectures) {
        const tk = normTitleKey(lec.title || '');
        if (tk) existingTitles.add(tk);
        for (const f of (lec.files || [])) {
          const fn = String(f.name || '').trim().toLowerCase();
          if (fn) existingFileNames.add(fn);
        }
      }
    }

    const newFiles = [];
    let alreadySyncedCount = 0;
    let newPdfCount = 0;
    for (const f of (sc.files || [])) {
      if (!f || !f.name) continue;
      const fnLower = f.name.trim().toLowerCase();
      const titleKey = normTitleKey(f.name);
      const alreadyExists = existingFileNames.has(fnLower) || (Boolean(titleKey) && existingTitles.has(titleKey));
      if (alreadyExists) {
        alreadySyncedCount++;
        totalAlreadySynced++;
      } else {
        newFiles.push(f);
        totalNewFiles++;
        if (/\.pdf$/i.test(f.name)) {
          newPdfCount++;
          totalNewPdfs++;
        }
      }
    }

    const isNewCourse = !matched;
    if (isNewCourse) totalNewCourses++;
    courses.push({
      name: sc.name,
      teamsChannel: sc.teamsChannel || sc.name,
      sharePointFrameId: typeof sc.sharePointFrameId === 'number' ? sc.sharePointFrameId : null,
      isNewCourse,
      newFiles,
      newPdfCount,
      alreadySyncedCount,
    });
  }

  return { courses, totalNewCourses, totalNewFiles, totalNewPdfs, totalAlreadySynced };
}

function chunkCatalogLecturesLocal(lectures, maxChunkBytes = CATALOG_CHUNK_MAX_BYTES) {
  const limit = Math.max(256 * 1024, Number(maxChunkBytes) || CATALOG_CHUNK_MAX_BYTES);
  const chunks = [];
  let current = [];
  let currentBytes = 0;
  for (const lec of (lectures || [])) {
    if (!lec || !lec.title) continue;
    let lecBytes = lec.title.length + (lec.notes || '').length + 256;
    for (const f of (lec.files || [])) {
      lecBytes += (f.base64Data ? f.base64Data.length : 0) + (f.name ? f.name.length : 0) + (f.url ? f.url.length : 0) + 128;
    }
    if (current.length > 0 && (currentBytes + lecBytes > limit || current.length >= 25)) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(lec);
    currentBytes += lecBytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function fetchRemoteCatalogCourses(targetBase, cfg) {
  try {
    const headers = {};
    if (cfg && cfg.syncToken && isAllowedLocalAppUrl(targetBase)) {
      headers.Authorization = 'Bearer ' + cfg.syncToken;
    }
    const resp = await fetch(targetBase + '/api/catalog', { method: 'GET', headers });
    if (!resp.ok) return null;
    const data = await resp.json();
    return Array.isArray(data.courses) ? data.courses : (data.catalog && Array.isArray(data.catalog.courses) ? data.catalog.courses : []);
  } catch {
    return null;
  }
}

const CATALOG_READ_ERROR = 'تعذر قراءة الكتالوج الحالي، فتم إيقاف النشر حتى لا تتكرر الملفات. تأكد من الرابط وأن الخادم يعمل.';

async function publishCoursesChunkedToCatalog(rawCourses, sourceTabId, { diffOnly = true, onProgress } = {}) {
  const cfg = await getConfig();
  const targetBase = (cfg.catalogUrl || cfg.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, '');
  if (!isAllowedCatalogUrl(targetBase)) {
    return { ok: false, error: 'رابط الكتالوج غير صالح — استخدم https:// أو http://localhost:3000' };
  }
  if (!Array.isArray(rawCourses) || !rawCourses.length) {
    return { ok: false, error: 'لا توجد مواد أو ملفات للنشر في الكتالوج.' };
  }

  let coursesToUpload = rawCourses;
  let skippedExisting = 0;
  if (diffOnly) {
    if (onProgress) onProgress(5, 'مقارنة الملفات المسحوبة مع الكتالوج الحالي...');
    const remoteCourses = await fetchRemoteCatalogCourses(targetBase, cfg);
    if (!remoteCourses) return { ok: false, error: CATALOG_READ_ERROR };
    const diff = computeCatalogDiffLocal(rawCourses, remoteCourses);
    skippedExisting = diff.totalAlreadySynced;
    coursesToUpload = diff.courses
      .filter((c) => c.newFiles.length > 0 || c.isNewCourse)
      .map((c) => ({
        name: c.name,
        teamsChannel: c.teamsChannel,
        sharePointFrameId: c.sharePointFrameId,
        files: c.newFiles,
      }));
    if (!coursesToUpload.length) {
      return {
        ok: true,
        alreadyUpToDate: true,
        skippedExisting,
        stats: { coursesCreated: 0, coursesUpdated: 0, lecturesAdded: 0, pdfsAdded: 0 },
      };
    }
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.syncToken && isAllowedLocalAppUrl(targetBase)) {
    headers.Authorization = 'Bearer ' + cfg.syncToken;
  }
  if (cfg.adminPasscode) headers['X-Masar-Admin-Passcode'] = cfg.adminPasscode;

  let totalCoursesCreated = 0;
  let totalCoursesUpdated = 0;
  let totalLecturesAdded = 0;
  let totalPdfsAdded = 0;
  let lastCatalogVersion = 0;
  let totalBatchesSent = 0;

  for (let ci = 0; ci < coursesToUpload.slice(0, 30).length; ci++) {
    if (SweepRunner.stopRequested) break;
    const c = coursesToUpload[ci];
    const files = Array.isArray(c.files) ? c.files : [];
    const lectures = [];
    let binaryPdfsAttached = 0;

    if (onProgress) {
      const pct = Math.round(10 + (ci / Math.max(1, coursesToUpload.length)) * 85);
      onProgress(pct, 'تجهيز ورفع (' + (ci + 1) + '/' + coursesToUpload.length + '): ' + c.name);
    }

    for (const f of files.slice(0, 120)) {
      if (SweepRunner.stopRequested) break;
      const fname = String(f.name || '').trim();
      if (!fname) continue;
      const folder = String(f.folder || '').trim();
      const cleanTitle = fname.replace(/\.[^.]+$/, '');
      const isPdf = /\.pdf$/i.test(fname);
      const fileObj = {
        name: fname,
        url: f.downloadUrl || f.viewUrl || f.restValueUrl || '',
        sizeBytes: Number(f.sizeBytes) || 0,
        mimeType: isPdf ? 'application/pdf' : 'application/octet-stream',
      };

      if (isPdf && binaryPdfsAttached < 12 && (f.restValueUrl || f.downloadUrl)) {
        let fetched = null;
        const frameId = typeof f.sharePointFrameId === 'number' ? f.sharePointFrameId : (typeof c.sharePointFrameId === 'number' ? c.sharePointFrameId : null);
        if (sourceTabId != null) {
          try {
            const sendOpts = typeof frameId === 'number' ? { frameId } : undefined;
            const r = await chrome.tabs.sendMessage(
              sourceTabId,
              { type: 'MASAR_FETCH_PDF_BYTES', url: f.downloadUrl || f.viewUrl, restValueUrl: f.restValueUrl || '', maxBytes: 8 * 1024 * 1024 },
              sendOpts
            );
            if (r && r.ok && r.base64Data) fetched = r;
          } catch {}
        }
        if (!fetched) {
          const direct = await fetchPdfBytesDirect(f.restValueUrl || f.downloadUrl, 8 * 1024 * 1024);
          if (direct && direct.ok && direct.base64Data) fetched = direct;
        }
        if (fetched && fetched.base64Data) {
          fileObj.base64Data = fetched.base64Data;
          fileObj.sizeBytes = fetched.sizeBytes || fileObj.sizeBytes;
          binaryPdfsAttached += 1;
        }
      }

      lectures.push({
        title: cleanTitle,
        folder,
        notes: folder ? ('مجلد SharePoint: ' + folder) : '',
        files: fileObj.url || fileObj.base64Data ? [fileObj] : [],
      });
    }

    const lectureChunks = lectures.length ? chunkCatalogLecturesLocal(lectures, CATALOG_CHUNK_MAX_BYTES) : [[]];
    for (let bi = 0; bi < lectureChunks.length; bi++) {
      if (SweepRunner.stopRequested) break;
      if (onProgress && lectureChunks.length > 1) {
        const pct = Math.round(10 + ((ci + (bi + 0.5) / lectureChunks.length) / Math.max(1, coursesToUpload.length)) * 85);
        onProgress(pct, 'رفع ' + c.name + ' (دفعة ' + (bi + 1) + '/' + lectureChunks.length + ')...');
      }
      const resp = await fetch(targetBase + '/api/catalog/import-from-extension', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          defaultPublished: cfg.catalogPublishMode !== 'draft',
          courses: [{
            name: String(c.name || '').trim(),
            teamsChannel: String(c.teamsChannel || c.name || '').trim(),
            lectures: lectureChunks[bi],
          }],
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: data.error || ('رفض الخادم النشر (' + resp.status + ') — تأكد من كلمة مرور الأدمن وصلاحية رابط الكتالوج.'),
        };
      }
      totalBatchesSent++;
      totalCoursesCreated += Number(data.stats?.coursesCreated || 0);
      totalCoursesUpdated += Number(data.stats?.coursesUpdated || 0);
      totalLecturesAdded += Number(data.stats?.lecturesAdded || 0);
      totalPdfsAdded += Number(data.stats?.pdfsAdded || 0);
      if (data.catalogVersion) lastCatalogVersion = data.catalogVersion;
    }
  }

  await appendSyncLog({
    kind: 'catalog',
    title: 'نشر في كتالوج مسار (v' + (lastCatalogVersion || '?') + ')',
    detail: '+' + totalLecturesAdded + ' محاضرة · ' + totalPdfsAdded + ' PDF' + (skippedExisting ? ' · تخطي ' + skippedExisting + ' مكرر' : ''),
  });

  return {
    ok: true,
    catalogVersion: lastCatalogVersion,
    skippedExisting,
    batchesSent: totalBatchesSent,
    stats: {
      coursesCreated: totalCoursesCreated,
      coursesUpdated: totalCoursesUpdated,
      lecturesAdded: totalLecturesAdded,
      pdfsAdded: totalPdfsAdded,
    },
  };
}

// =========================================================
// RESILIENT BACKGROUND SWEEP RUNNER (SURVIVES POPUP CLOSE!)
// =========================================================
const SweepRunner = {
  stopRequested: false,
  pendingDiffBatch: null, // { tabId, courses, diff }
  state: {
    running: false,
    kind: '',
    pct: 0,
    label: '',
    statusText: '',
    statusKind: '',
    diffPreview: null,
    updatedAt: '',
  },

  async updateState(patch) {
    this.state = { ...this.state, ...patch, updatedAt: new Date().toISOString() };
    try {
      await chrome.storage.local.set({ activeJob: this.state });
    } catch {}
    try {
      chrome.runtime.sendMessage({ type: 'MASAR_JOB_PROGRESS', state: this.state, pdfQueueStats: PdfDownloadQueue.stats }, () => {
        void chrome.runtime.lastError;
      });
    } catch {}
  },

  async scanActiveTabFrames(tabId, allowedGroups) {
    const frameResults = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: inlineFrameScanner, args: [allowedGroups] });
    const allCourses = new Set(), allItems = [], allLinks = new Set(), textChunks = [], allChatMsgs = [];
    let sourceType = 'teams', sourceName = '', activeCourse = '', channelUrl = '', firstNote = '', groupSubtitle = '', membersCount = 0;
    for (const frame of frameResults || []) {
      const r = frame && frame.result;
      if (!r) continue;
      if (r.sourceType === 'whatsapp') sourceType = 'whatsapp';
      if (r.note && !firstNote) firstNote = r.note;
      if (r.activeCourse && !activeCourse) activeCourse = r.activeCourse;
      if (r.channelUrl && !channelUrl) channelUrl = r.channelUrl;
      if (r.sourceName && !sourceName) sourceName = r.sourceName;
      if (r.groupSubtitle && !groupSubtitle) groupSubtitle = r.groupSubtitle;
      if (r.membersCount && r.membersCount > membersCount) membersCount = r.membersCount;
      (r.courses || []).forEach((c) => allCourses.add(c));
      (r.items || []).forEach((it) => allItems.push(it));
      (r.chatMessages || []).forEach((cm) => allChatMsgs.push(cm));
      (r.links || []).forEach((l) => allLinks.add(l));
      if (r.pageText && r.pageText.length > 30) textChunks.push(r.pageText);
    }
    return { sourceType, sourceName: sourceName || activeCourse, activeCourse, channelUrl, courses: Array.from(allCourses), items: allItems, chatMessages: allChatMsgs.slice(-80), groupSubtitle, membersCount, links: Array.from(allLinks), pageText: textChunks.join('\n===\n').slice(0, 12000), note: firstNote };
  },

  async tryClickCourse(tabId, courseName) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: clickCourseInTeams, args: [courseName] });
    for (const r of results || []) if (r && r.result && r.result.clicked) return r.result;
    return { clicked: false };
  },

  async tryGoBack(tabId) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: goBackToAllTeams });
    for (const r of results || []) if (r && r.result && r.result.navigatedBack) return true;
    return false;
  },

  async listChannels(tabId, courseName) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: listAcademicChannelsForTeam, args: [courseName] });
    for (const r of results || []) {
      if (r && Array.isArray(r.result) && r.result.length > 0) return r.result;
    }
    return [];
  },

  async clickChannel(tabId, courseName, channelName) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: clickChannelInTeam, args: [courseName, channelName] });
    for (const r of results || []) if (r && r.result && r.result.clicked) return true;
    return false;
  },

  async waitForCourseHeader(tabId, targetCourseName, maxTries = 6) {
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
    const targetToks = norm(targetCourseName).split(/\s+/).filter((t) => t.length >= 3 && !['fall', 'spring', '2025', '2026', 'anu', 'fcds', 'intro'].includes(t));
    for (let t = 0; t < maxTries; t++) {
      try {
        const res = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
        const hdr = (res && res[0] && res[0].result) || '';
        if (hdr) {
          const hNorm = norm(hdr);
          if (!targetToks.length || targetToks.some((tk) => hNorm.includes(tk))) return hdr;
        }
      } catch {}
      await sleep(750);
    }
    return '';
  },

  async navigateToCourse(tabId, cname) {
    let ck = await this.tryClickCourse(tabId, cname);
    if (ck.clicked && !ck.openedChannel) {
      await sleep(800);
      if (this.stopRequested) return false;
      ck = await this.tryClickCourse(tabId, cname);
    }
    if (!ck.clicked && await this.tryGoBack(tabId)) {
      await sleep(1650);
      if (this.stopRequested) return false;
      ck = await this.tryClickCourse(tabId, cname);
      if (ck.clicked && !ck.openedChannel) {
        await sleep(800);
        ck = await this.tryClickCourse(tabId, cname);
      }
    }
    if (!ck.clicked) return false;
    await sleep(1000);
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensurePostsStreamOpen, args: [cname] });
    await this.waitForCourseHeader(tabId, cname, 7);
    return true;
  },

  async getKnownCourseNames() {
    try {
      const st = await chrome.storage.local.get(['confirmedCourses', 'catalogCourses', 'excludedCourses']);
      const all = [
        ...(Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []),
        ...(Array.isArray(st.catalogCourses) ? st.catalogCourses : []),
        ...(Array.isArray(st.excludedCourses) ? st.excludedCourses : []),
      ];
      return Array.from(new Set(all.map((c) => String(c || '').trim()).filter((c) => c.length >= 3)));
    } catch {
      return [];
    }
  },

  async scanSharedAcrossFrames(tabId, courseFallback, skipSiteUrls = [], allowUnseenFallback = false, otherCourseNames = [], restOnly = false, explicitSiteUrl = '', targetFrameId = null) {
    const execTarget = (typeof targetFrameId === 'number') ? { tabId, frameIds: [targetFrameId] } : { tabId, allFrames: true };
    const frameResults = await chrome.scripting.executeScript({ target: execTarget, func: scanSharedFrameAsync, args: [courseFallback || '', skipSiteUrls || [], Boolean(allowUnseenFallback), Array.isArray(otherCourseNames) ? otherCourseNames : [], Boolean(restOnly), String(explicitSiteUrl || '')] });
    const files = [], folders = new Set(), folderItemsMap = new Map(), discoveredFoldersMap = new Map();
    const debugFrames = [];
    const seenFileKeys = new Set();
    let usedRest = false, hasClassMaterialsRest = false, activeCourse = courseFallback || '', channelUrl = '', siteUrl = '', sharePointFrameId = null;
    let circuitBroken = false, circuitStatus = 0, breadcrumbPath = [], rowSignature = '';
    let skippedMismatchInfo = null, skippedStaleCount = 0, staleOtherCourse = '';
    for (const fr of frameResults || []) {
      const r = fr && fr.result;
      if (!r) continue;
      let frameHost = '';
      try { frameHost = new URL(String(r.channelUrl || r.siteUrl || '')).hostname; } catch {}
      if (frameHost || r.usedRest || r.skippedHidden || r.skippedStale || r.skippedMismatch) {
        const tag = (frameHost || 'frame')
          + (r.usedRest ? ':REST' : '')
          + (r.skippedHidden ? ':hidden' : '')
          + (r.skippedStale ? ':stale' : '')
          + (r.skippedMismatch ? ':mismatch' : '')
          + ((r.files && r.files.length) ? (':' + r.files.length + 'f') : '');
        if (!debugFrames.includes(tag) && debugFrames.length < 8) debugFrames.push(tag);
      }
      if (r.skippedHidden) continue;
      if (r.skippedStale) {
        skippedStaleCount++;
        if (r.staleOtherCourse && !staleOtherCourse) staleOtherCourse = r.staleOtherCourse;
        continue;
      }
      if (r.skippedMismatch) {
        if (!skippedMismatchInfo && r.mismatchInfo) skippedMismatchInfo = r.mismatchInfo;
        continue;
      }
      if (r.circuitBroken) {
        circuitBroken = true;
        circuitStatus = Number(r.status || 401);
        TeamsSafetyBreaker.trip(circuitStatus, circuitStatus === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
      }
      if (r.usedRest) {
        usedRest = true;
        if (r.hasClassMaterialsRest) hasClassMaterialsRest = true;
        if (typeof fr.frameId === 'number') sharePointFrameId = fr.frameId;
      }
      if (r.siteUrl && !siteUrl) {
        siteUrl = r.siteUrl;
        if (sharePointFrameId == null && typeof fr.frameId === 'number') sharePointFrameId = fr.frameId;
      }
      if (r.activeCourse && !activeCourse) activeCourse = r.activeCourse;
      if (r.channelUrl && !channelUrl) channelUrl = r.channelUrl;
      if (Array.isArray(r.breadcrumbPath) && r.breadcrumbPath.length > breadcrumbPath.length) {
        breadcrumbPath = r.breadcrumbPath;
      }
      if (r.rowSignature && (!rowSignature || (r.files && r.files.length > 0) || (r.folders && r.folders.length > 0))) {
        rowSignature = r.rowSignature;
      }
      for (const f of (r.files || [])) {
        const k = (String(f.folder || '') + '|' + String(f.name || '')).toLowerCase();
        if (!seenFileKeys.has(k)) {
          seenFileKeys.add(k);
          files.push({ ...f, sharePointFrameId: typeof fr.frameId === 'number' ? fr.frameId : sharePointFrameId });
        }
      }
      for (const fld of (r.folders || [])) folders.add(fld);
      for (const fi of (r.folderItems || [])) {
        if (fi && fi.name && !folderItemsMap.has(fi.name.toLowerCase())) {
          folderItemsMap.set(fi.name.toLowerCase(), fi);
        }
      }
      for (const df of (r.discoveredFolders || [])) {
        if (!df) continue;
        const fp = Array.isArray(df.folderPath) ? df.folderPath.map((s) => String(s || '').trim()).filter(Boolean) : String(df.folder || '').split('/').map((s) => s.trim()).filter(Boolean);
        if (!fp.length) continue;
        const fk = fp.join('/').toLowerCase();
        const prev = discoveredFoldersMap.get(fk);
        if (!prev) {
          discoveredFoldersMap.set(fk, {
            folder: fp.join(' / '),
            path: fp,
            modifiedAt: String(df.modifiedAt || ''),
            modifiedBy: String(df.modifiedBy || ''),
          });
        } else {
          if (!prev.modifiedAt && df.modifiedAt) prev.modifiedAt = String(df.modifiedAt);
          if (!prev.modifiedBy && df.modifiedBy) prev.modifiedBy = String(df.modifiedBy);
        }
      }
    }
    const finalCourse = activeCourse || courseFallback || '';
    return {
      usedRest,
      hasClassMaterialsRest,
      circuitBroken,
      circuitStatus,
      siteUrl,
      sharePointFrameId,
      activeCourse: finalCourse,
      channelUrl,
      breadcrumbPath,
      rowSignature,
      files: files.map((f) => ({ ...f, courseGuess: finalCourse || f.courseGuess || '' })),
      folders: Array.from(folders),
      folderItems: Array.from(folderItemsMap.values()),
      discoveredFolders: Array.from(discoveredFoldersMap.values()),
      skippedMismatchInfo,
      skippedStaleCount,
      staleOtherCourse,
      debugFrames,
    };
  },

  async openSharedTabReliably(tabId, { forceBounce = false } = {}) {
    if (forceBounce && !TeamsSafetyBreaker.isTripped()) {
      try {
        await chrome.scripting.executeScript({ target: { tabId }, func: bounceTeamsSharedTab });
      } catch {}
      await sleep(1100);
    }
    for (let tryIdx = 0; tryIdx < 6; tryIdx++) {
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return { opened: false, stopped: true };
      const target = tryIdx < 3 ? { tabId } : { tabId, allFrames: true };
      let res = [];
      try {
        res = await chrome.scripting.executeScript({ target, func: ensureSharedTabOpen, args: [false] });
      } catch {}
      const list = (res || []).map((r) => r && r.result).filter(Boolean);
      if (list.some((r) => r.alreadyOpen && r.selected)) {
        return { opened: true, alreadyOpen: true };
      }
      if (list.some((r) => r.switched)) {
        // Read-only confirmation probe on the exact same target — never re-click Shared to confirm!
        for (let poll = 0; poll < 3; poll++) {
          await sleep(600);
          if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return { opened: false, stopped: true };
          try {
            const confirmRes = await chrome.scripting.executeScript({ target, func: isSharedTabSelectedOnly });
            const confirmList = (confirmRes || []).map((r) => r && r.result).filter(Boolean);
            if (confirmList.some((r) => r.selected)) {
              return { opened: true, switched: true };
            }
          } catch {}
        }
        continue;
      }
      if (list.some((r) => r.switchedToGeneral)) {
        await sleep(1600);
        continue;
      }
      if (list.some((r) => r.openedOverflow)) {
        await sleep(600);
        continue;
      }
      await sleep(850);
    }
    return { opened: false };
  },

  async resolveTenantSpContext(tabId) {
    let tenantOrigin = '';
    let mainSpFrameId = null;
    const sitesMap = new Map();
    let circuitBroken = false;
    let circuitStatus = 0;

    try {
      const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: discoverTenantSpSitesAsync });
      for (const fr of res || []) {
        const r = fr && fr.result;
        if (!r || !r.isSp) continue;
        if (r.circuitBroken) {
          circuitBroken = true;
          circuitStatus = r.status || 401;
          TeamsSafetyBreaker.trip(circuitStatus, circuitStatus === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
        }
        const normMain = normalizeSpTenantOrigin(r.mainTenantOrigin || r.origin);
        if (normMain && (!tenantOrigin || !r.isMyHost)) tenantOrigin = normMain;
        if (!r.isMyHost && typeof fr.frameId === 'number' && mainSpFrameId == null) {
          mainSpFrameId = fr.frameId;
        }
        for (const s of (r.sites || [])) {
          if (s && s.siteUrl && !sitesMap.has(s.siteUrl.toLowerCase())) {
            sitesMap.set(s.siteUrl.toLowerCase(), s);
          }
        }
      }
    } catch {}

    let workerAuthNeeded = false;
    if (tenantOrigin) {
      try {
        const prev = await chrome.storage.local.get('lastSpTenantOrigin');
        if (!prev || !prev.lastSpTenantOrigin || mainSpFrameId != null) {
          await chrome.storage.local.set({ lastSpTenantOrigin: tenantOrigin });
        }
      } catch {}
    } else {
      try {
        const st = await chrome.storage.local.get('lastSpTenantOrigin');
        tenantOrigin = normalizeSpTenantOrigin(st && st.lastSpTenantOrigin);
      } catch {}
    }

    if (tenantOrigin && !circuitBroken && !TeamsSafetyBreaker.isTripped()) {
      const wr = await discoverTenantSpSitesInWorker(tenantOrigin);
      if (wr.circuitBroken) {
        circuitBroken = true;
        circuitStatus = wr.circuitStatus || 401;
      } else if (wr.authNeeded) {
        workerAuthNeeded = true;
      } else if (wr.ok) {
        for (const s of (wr.sites || [])) {
          if (s && s.siteUrl && !sitesMap.has(s.siteUrl.toLowerCase())) {
            sitesMap.set(s.siteUrl.toLowerCase(), s);
          }
        }
      }
    }

    return {
      tenantOrigin,
      mainSpFrameId,
      workerAuthNeeded,
      sites: Array.from(sitesMap.values()),
      circuitBroken,
      circuitStatus,
    };
  },

  async tryDirectTenantCrawlForCourse(tabId, courseName, otherCourseNames = [], tenantCtx = null) {
    if (!courseName || TeamsSafetyBreaker.isTripped()) return null;
    const ctx = tenantCtx || await this.resolveTenantSpContext(tabId);
    if (ctx.circuitBroken || TeamsSafetyBreaker.isTripped()) {
      return { circuitBroken: true, circuitStatus: ctx.circuitStatus || TeamsSafetyBreaker.status || 401, activeCourse: courseName, files: [], folders: [], folderEntries: [] };
    }
    if (!ctx.tenantOrigin) return null;

    let matched = matchCourseToTenantSite(courseName, ctx.sites, otherCourseNames);
    if (!matched && !ctx.workerAuthNeeded) {
      const extra = await discoverTenantSpSitesInWorker(ctx.tenantOrigin, courseName);
      if (extra.circuitBroken) {
        return { circuitBroken: true, circuitStatus: extra.circuitStatus || 401, activeCourse: courseName, files: [], folders: [], folderEntries: [] };
      }
      if (extra.authNeeded) ctx.workerAuthNeeded = true;
      if (extra.ok && extra.sites.length) {
        const seen = new Set(ctx.sites.map((s) => s.siteUrl.toLowerCase()));
        for (const s of extra.sites) {
          if (!seen.has(s.siteUrl.toLowerCase())) {
            seen.add(s.siteUrl.toLowerCase());
            ctx.sites.push(s);
          }
        }
        matched = matchCourseToTenantSite(courseName, ctx.sites, otherCourseNames);
      }
    }
    if (!matched || !matched.siteUrl) return null;

    let wCrawl = null;
    if (!ctx.workerAuthNeeded) {
      wCrawl = await crawlSpSiteViaRestInWorker(matched.siteUrl, courseName, matched.title, ctx.tenantOrigin);
      if (wCrawl && wCrawl.circuitBroken) return wCrawl;
      if (wCrawl && wCrawl.authNeeded) ctx.workerAuthNeeded = true;
      if (wCrawl && wCrawl.usedRest && (wCrawl.files.length > 0 || (wCrawl.folderEntries && wCrawl.folderEntries.length > 0))) {
        return wCrawl;
      }
    }

    // Fallback: if worker cookies were unavailable and a main SharePoint frame is mounted, crawl ONLY that frame
    if ((!wCrawl || wCrawl.authNeeded) && ctx.mainSpFrameId != null) {
      const fScan = await this.scanSharedAcrossFrames(tabId, courseName, [], false, otherCourseNames, true, matched.siteUrl, ctx.mainSpFrameId);
      if (fScan && (fScan.circuitBroken || (fScan.usedRest && (fScan.files.length > 0 || (fScan.discoveredFolders && fScan.discoveredFolders.length > 0))))) {
        return {
          ...fScan,
          folderEntries: fScan.discoveredFolders || [],
        };
      }
    }
    return wCrawl && wCrawl.usedRest ? wCrawl : null;
  },

  async crawlSharedFolderTree(tabId, resolvedCourse, pathStack, currentFolders, progressLabel, basePct, skipSiteUrls, state) {
    if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
    if (pathStack.length >= MAX_CRAWL_DEPTH) return;
    for (const fld of (currentFolders || [])) {
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
      if (state.foldersVisited >= MAX_FOLDERS_PER_COURSE) return;
      const cleanFld = String(fld || '').trim();
      if (!cleanFld) continue;
      const nextPath = [...pathStack, cleanFld];
      const pathKey = nextPath.join('/').toLowerCase();
      if (state.visitedPaths.has(pathKey)) continue;
      state.visitedPaths.add(pathKey);
      state.foldersVisited++;

      const nextFolderLabel = nextPath.join(' / ');
      await this.updateState({
        pct: Math.min(92, basePct + Math.min(40, state.foldersVisited * 3)),
        label: progressLabel + ' ← ' + nextFolderLabel + ' (انتظار بشري آمن)',
      });

      const clickRes = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: clickSharedFolderInFrame,
        args: [cleanFld],
      });
      const clickedFrame = (clickRes || []).find((r) => r && r.result && r.result.clicked);
      if (!clickedFrame) continue;
      const activeFrameId = typeof clickedFrame.frameId === 'number' ? clickedFrame.frameId : null;

      await humanDelay(FOLDER_MIN_DELAY_MS, FOLDER_MAX_DELAY_MS);
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;

      let sub = await this.scanSharedAcrossFrames(tabId, resolvedCourse, skipSiteUrls);
      if (sub.circuitBroken) {
        state.circuitBroken = true;
        state.circuitStatus = sub.circuitStatus;
        return;
      }
      if (!sub.files.length && !sub.folders.length && (!sub.rowSignature || sub.rowSignature === state.lastSignature)) {
        await sleep(1800);
        if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
        sub = await this.scanSharedAcrossFrames(tabId, resolvedCourse, skipSiteUrls);
        if (sub.circuitBroken) {
          state.circuitBroken = true;
          state.circuitStatus = sub.circuitStatus;
          return;
        }
      }
      const prevSig = state.lastSignature;
      const navChanged = Boolean(
        (sub.rowSignature && sub.rowSignature !== prevSig)
        || (Array.isArray(sub.breadcrumbPath) && sub.breadcrumbPath.some((seg) => seg.toLowerCase() === cleanFld.toLowerCase()))
      );
      if (!navChanged) {
        // Click did not navigate into the folder; skip without polluting parent files under child path
        continue;
      }
      if (sub.rowSignature) state.lastSignature = sub.rowSignature;

      for (const f of sub.files) {
        const tagged = {
          ...f,
          folder: nextFolderLabel,
          folderPath: [...nextPath],
          courseGuess: resolvedCourse || f.courseGuess,
        };
        const fk = (pathKey + '|' + String(tagged.name || '')).toLowerCase();
        if (!state.seenKeys.has(fk)) {
          state.seenKeys.add(fk);
          state.allFiles.push(tagged);
        }
      }
      state.allFolders.add(nextFolderLabel);
      if (state.allFolderEntries) {
        const parentMeta = state.folderMetaMap ? state.folderMetaMap.get(cleanFld.toLowerCase()) : null;
        if (!state.allFolderEntries.has(pathKey)) {
          state.allFolderEntries.set(pathKey, {
            folder: nextFolderLabel,
            path: [...nextPath],
            modifiedAt: (parentMeta && parentMeta.modifiedAt) || '',
            modifiedBy: (parentMeta && parentMeta.modifiedBy) || '',
          });
        }
        for (const fi of (sub.folderItems || [])) {
          if (!fi || !fi.name) continue;
          const childPath = [...nextPath, String(fi.name).trim()];
          const childKey = childPath.join('/').toLowerCase();
          if (!state.allFolderEntries.has(childKey)) {
            state.allFolderEntries.set(childKey, {
              folder: childPath.join(' / '),
              path: childPath,
              modifiedAt: String(fi.modifiedAt || ''),
              modifiedBy: String(fi.modifiedBy || ''),
            });
          }
        }
      }

      if (sub.folders.length > 0 && nextPath.length < MAX_CRAWL_DEPTH) {
        await this.crawlSharedFolderTree(tabId, resolvedCourse, nextPath, sub.folders, progressLabel, basePct, skipSiteUrls, state);
        if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
      }

      // Navigate cleanly back to parent folder in the exact SharePoint frame that was clicked!
      const parentLabel = pathStack.length === 0 ? 'Documents' : (pathStack[pathStack.length - 1] || 'General');
      const isLeavingRootReplacement = pathStack.length === 0 || nextPath.length === 2;
      const backTarget = activeFrameId !== null ? { tabId, frameIds: [activeFrameId] } : { tabId, allFrames: true };
      const backRes = await chrome.scripting.executeScript({
        target: backTarget,
        func: navigateBackFromSharedFolder,
        args: [parentLabel, isLeavingRootReplacement],
      });
      let didNavBack = (backRes || []).some((r) => r && r.result && r.result.navigated);
      if (!didNavBack && isLeavingRootReplacement) {
        const rootBackRes = await chrome.scripting.executeScript({
          target: backTarget,
          func: goBackToGeneralSharedInFrame,
        });
        didNavBack = (rootBackRes || []).some((r) => r && r.result && r.result.clicked);
      }
      // Restore parent signature so sibling navigation compares against parent, NOT previous child!
      state.lastSignature = prevSig;
      await humanDelay(FOLDER_MIN_DELAY_MS, FOLDER_MAX_DELAY_MS);
      if (!didNavBack) {
        // Avoid clicking sibling folders while still stuck inside the previous child folder
        break;
      }
    }
  },

  async collectSharedForCourse(tabId, courseName, progressLabel, basePct, skipSiteUrls = [], tenantCtx = null, skipDirectFastPath = false) {
    const knownAll = await this.getKnownCourseNames();
    const otherCourseNames = knownAll.filter((c) => !courseName || c.toLowerCase() !== courseName.toLowerCase());
    const openState = await this.openSharedTabReliably(tabId);
    let base = { usedRest: false, circuitBroken: false, circuitStatus: 0, siteUrl: '', sharePointFrameId: null, activeCourse: courseName || '', channelUrl: '', breadcrumbPath: [], rowSignature: '', files: [], folders: [], skippedMismatchInfo: null, skippedStaleCount: 0, staleOtherCourse: '', debugFrames: [] };

    for (let attempt = 0; attempt < 13; attempt++) {
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) break;
      await sleep(1000);
      if ((attempt === 2 || attempt === 6) && base.skippedStaleCount > 0 && !base.usedRest && base.files.length === 0 && base.folders.length === 0) {
        await this.openSharedTabReliably(tabId, { forceBounce: true });
        await sleep(1200);
      } else if ((attempt === 3 || attempt === 7) && !base.usedRest && base.files.length === 0 && base.folders.length === 0) {
        await this.openSharedTabReliably(tabId, { forceBounce: attempt === 7 });
        await sleep(1000);
      }
      base = await this.scanSharedAcrossFrames(tabId, courseName, skipSiteUrls, attempt >= 3, otherCourseNames);
      if (base.circuitBroken) break;
      if (base.usedRest && (base.files.length > 0 || attempt >= 2)) break;
      if (!base.usedRest && (base.files.length > 0 || base.folders.length > 0) && attempt >= 2) break;
      if (!skipDirectFastPath && attempt === 1 && courseName && !base.usedRest && base.files.length === 0 && base.folders.length === 0) {
        const direct = await this.tryDirectTenantCrawlForCourse(tabId, courseName, otherCourseNames, tenantCtx);
        if (direct && (direct.circuitBroken || direct.files.length > 0 || (direct.folderEntries && direct.folderEntries.length > 0))) {
          return direct;
        }
      }
    }

    const resolvedCourse = courseName || base.activeCourse;
    if (base.circuitBroken || TeamsSafetyBreaker.isTripped()) {
      return {
        circuitBroken: true,
        circuitStatus: base.circuitStatus || TeamsSafetyBreaker.status || 401,
        siteUrl: base.siteUrl,
        sharePointFrameId: base.sharePointFrameId,
        activeCourse: resolvedCourse,
        channelUrl: base.channelUrl,
        files: [],
        folders: [],
      };
    }

    const hasGeneralFolderRow = base.folders.some((f) => /^(general|عامة)$/i.test(String(f || '').trim()));
    const isAtLibraryRoot = !base.usedRest && (hasGeneralFolderRow || (Array.isArray(base.breadcrumbPath) && base.breadcrumbPath.length === 0 && base.folders.length > 0 && base.files.length === 0));
    const rootStack = isAtLibraryRoot
      ? []
      : (Array.isArray(base.breadcrumbPath) && base.breadcrumbPath.length > 0 ? [...base.breadcrumbPath] : ['General']);
    const allFiles = base.files.map((f) => {
      if (Array.isArray(f.folderPath) && f.folderPath.length > 0) return f;
      const segs = String(f.folder || 'General').split('/').map((s) => s.trim()).filter(Boolean);
      return { ...f, folder: segs.join(' / ') || 'General', folderPath: segs.length ? segs : ['General'] };
    });
    const seenKeys = new Set(allFiles.map((f) => ((f.folderPath || [f.folder || 'General']).join('/') + '|' + String(f.name || '')).toLowerCase()));
    const allFolders = new Set(base.folders);
    const allFolderEntries = new Map();
    const folderMetaMap = new Map();
    for (const fi of (base.folderItems || [])) {
      if (fi && fi.name) folderMetaMap.set(String(fi.name).trim().toLowerCase(), fi);
    }
    const registerFolderEntry = (pathArr, modAt = '', modBy = '') => {
      const cleanArr = (pathArr || []).map((s) => String(s || '').trim()).filter(Boolean);
      if (!cleanArr.length) return;
      const fk = cleanArr.join('/').toLowerCase();
      const prev = allFolderEntries.get(fk);
      if (!prev) {
        allFolderEntries.set(fk, {
          folder: cleanArr.join(' / '),
          path: cleanArr,
          modifiedAt: String(modAt || ''),
          modifiedBy: String(modBy || ''),
        });
      } else {
        if (!prev.modifiedAt && modAt) prev.modifiedAt = String(modAt);
        if (!prev.modifiedBy && modBy) prev.modifiedBy = String(modBy);
      }
    };
    for (const df of (base.discoveredFolders || [])) {
      registerFolderEntry(df.path || String(df.folder || '').split('/'), df.modifiedAt, df.modifiedBy);
    }
    for (const fi of (base.folderItems || [])) {
      if (!fi || !fi.name) continue;
      registerFolderEntry([...rootStack, fi.name], fi.modifiedAt, fi.modifiedBy);
    }

    const cmFolderToCrawl = (base.usedRest && !base.hasClassMaterialsRest)
      ? base.folders.filter((f) => /^(class materials|مواد الفئة)$/i.test(String(f || '').trim()))
      : [];
    const domFoldersToCrawl = !base.usedRest ? base.folders : cmFolderToCrawl;

    if (domFoldersToCrawl.length > 0) {
      const domStartStack = !base.usedRest ? rootStack : ['General'];
      const crawlState = {
        allFiles,
        allFolders,
        allFolderEntries,
        folderMetaMap,
        seenKeys,
        visitedPaths: new Set(domStartStack.length ? [domStartStack.join('/').toLowerCase()] : []),
        foldersVisited: 0,
        lastSignature: base.rowSignature || '',
        circuitBroken: false,
        circuitStatus: 0,
      };
      await this.crawlSharedFolderTree(tabId, resolvedCourse, domStartStack, domFoldersToCrawl, progressLabel, basePct, skipSiteUrls, crawlState);
      if (crawlState.circuitBroken || TeamsSafetyBreaker.isTripped()) {
        return {
          circuitBroken: true,
          circuitStatus: crawlState.circuitStatus || TeamsSafetyBreaker.status || 401,
          siteUrl: base.siteUrl,
          sharePointFrameId: base.sharePointFrameId,
          activeCourse: resolvedCourse,
          channelUrl: base.channelUrl,
          files: allFiles,
          folders: Array.from(allFolders),
          folderEntries: Array.from(allFolderEntries.values()),
        };
      }
    }
    const diagHint = ' [shared=' + (openState && openState.opened ? 'ok' : 'no') + (Array.isArray(base.debugFrames) && base.debugFrames.length ? ('; frames=' + base.debugFrames.join(',')) : '') + ']';
    const skipReason = (!allFiles.length && !allFolders.size)
      ? (base.staleOtherCourse
        ? ('إطار Teams عالق على ملفات مادة أخرى («' + base.staleOtherCourse + '») — اضغط F5 لتحديث صفحة Teams داخل هذه المادة ثم أعد المحاولة' + diagHint)
        : (base.skippedMismatchInfo
          ? ('عدم تطابق اسم موقع SharePoint: ' + (base.skippedMismatchInfo.webTitle || base.skippedMismatchInfo.sitePath || base.skippedMismatchInfo.siteUrl) + diagHint)
          : (base.skippedStaleCount ? ('إطار SharePoint قديم من مادة سابقة — اضغط F5 في Teams ثم أعد المحاولة' + diagHint) : ('لم يتم فتح تبويب Shared أو المجلد فارغ' + diagHint))))
      : '';
    return {
      circuitBroken: false,
      circuitStatus: 0,
      siteUrl: base.siteUrl,
      sharePointFrameId: base.sharePointFrameId,
      activeCourse: resolvedCourse,
      channelUrl: base.channelUrl,
      files: allFiles,
      folders: Array.from(allFolders),
      folderEntries: Array.from(allFolderEntries.values()),
      skipReason,
    };
  },

  async runSweepPosts(tabId, confirmed) {
    let visited = 0, channelsScanned = 0, added = 0, updated = 0, dupes = 0, errs = [];
    for (let i = 0; i < confirmed.length; i++) {
      if (this.stopRequested) break;
      const cname = confirmed[i];
      const pct = Math.round(((i + 0.25) / confirmed.length) * 100);
      await this.updateState({ pct, label: 'المواعيد (' + (i + 1) + '/' + confirmed.length + '): ' + cname });
      const okNav = await this.navigateToCourse(tabId, cname);
      if (!okNav) continue;
      visited++;

      const channels = await this.listChannels(tabId, cname);
      const targets = channels.length > 0 ? channels : ['General'];
      for (let ci = 0; ci < targets.length; ci++) {
        if (this.stopRequested) break;
        const chName = targets[ci];
        if (ci > 0) {
          await this.updateState({ pct: Math.min(98, pct + 5), label: cname + ' ← قناة ' + chName });
          const clickedCh = await this.clickChannel(tabId, cname, chName);
          if (!clickedCh) continue;
          await sleep(1400);
          await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensurePostsTabSelectedOnly });
        } else {
          await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensurePostsTabSelectedOnly });
        }
        await sleep(1500);
        if (this.stopRequested) break;
        const scan = await this.scanActiveTabFrames(tabId, []);
        channelsScanned++;
        if (scan.items.length > 0 || scan.pageText.length >= 40) {
          const res = await executePushSync({
            type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
            channelUrl: scan.channelUrl || '', confirmedCoursesOnly: true, courses: [cname],
            items: scan.items.map((it) => ({ ...it, courseGuess: cname })),
            sharedFiles: [], pageText: scan.pageText, pageLinks: scan.links, force: true,
          });
          if (res.ok) { added += res.addedCount || 0; updated += res.updatedCount || 0; dupes += res.duplicateCount || 0; }
          else errs.push(res.error);
        }
      }
    }
    return {
      ok: !errs.length || added > 0 || updated > 0 || dupes > 0,
      text: (errs.length ? 'انتهى سحب المواعيد مع أخطاء جزئية ⚠️' : 'انتهى سحب المواعيد والمنشورات ✓') +
        '\n• تم فحص: ' + visited + ' مادة (' + channelsScanned + ' قناة)' +
        '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : '') +
        (errs.length ? '\n• أخطاء (' + errs.length + '): ' + errs[0] : ''),
      kind: errs.length ? 'err' : 'ok',
    };
  },

  async runSweepShared(tabId, confirmed, { collectOnly = false } = {}) {
    let visited = 0, added = 0, updated = 0, dupes = 0, totalLectures = 0, totalPdfs = 0, perCourseLog = [], errs = [];
    const seenSiteUrls = [];
    const collectedCourses = [];

    const pushSharedInChunks = async (cname, chUrl, fileList, spFrameId, folderEntries = []) => {
      let cAdd = 0, cUpd = 0, cDup = 0;
      if (!fileList.length && folderEntries.length) {
        const res = await executePushSync({
          type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
          sourceTabId: tabId, sharePointFrameId: spFrameId,
          channelUrl: chUrl || '', confirmedCoursesOnly: true, courses: [cname],
          items: [], sharedFiles: [], sharedFolders: folderEntries.slice(0, 300), force: true,
        });
        if (!res.ok) return { ok: false, error: res.error };
        return { ok: true, addedCount: res.addedCount || 0, updatedCount: res.updatedCount || 0, duplicateCount: res.duplicateCount || 0 };
      }
      for (let off = 0; off < fileList.length; off += 40) {
        const chunk = fileList.slice(off, off + 40);
        const res = await executePushSync({
          type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
          sourceTabId: tabId, sharePointFrameId: spFrameId,
          channelUrl: chUrl || '', confirmedCoursesOnly: true, courses: [cname],
          items: [], sharedFiles: chunk, sharedFolders: off === 0 ? folderEntries.slice(0, 300) : [], force: true,
        });
        if (!res.ok) return { ok: false, error: res.error };
        cAdd += res.addedCount || 0;
        cUpd += res.updatedCount || 0;
        cDup += res.duplicateCount || 0;
      }
      return { ok: true, addedCount: cAdd, updatedCount: cUpd, duplicateCount: cDup };
    };

    const knownAll = await this.getKnownCourseNames();
    let tenantCtx = await this.resolveTenantSpContext(tabId);
    if (!tenantCtx.tenantOrigin && !this.stopRequested && !TeamsSafetyBreaker.isTripped()) {
      await this.openSharedTabReliably(tabId);
      await sleep(2000);
      tenantCtx = await this.resolveTenantSpContext(tabId);
    }

    for (let i = 0; i < confirmed.length; i++) {
      if (this.stopRequested) break;
      const cname = confirmed[i];
      const otherCourseNames = knownAll.filter((c) => !cname || c.toLowerCase() !== cname.toLowerCase());
      const pct = Math.round(((i + 0.2) / confirmed.length) * (collectOnly ? 78 : 100));
      await this.updateState({ pct, label: (collectOnly ? 'مسح للكتالوج' : 'ملفات Shared') + ' (' + (i + 1) + '/' + confirmed.length + '): ' + cname });

      let shared = null;
      if (tenantCtx && tenantCtx.tenantOrigin) {
        const direct = await this.tryDirectTenantCrawlForCourse(tabId, cname, otherCourseNames, tenantCtx);
        if (direct && (direct.circuitBroken || direct.files.length > 0 || (direct.folderEntries && direct.folderEntries.length > 0))) {
          shared = direct;
          if (!direct.circuitBroken && i < confirmed.length - 1) {
            await humanDelay(2000, 3500);
          }
        }
      }
      if (!shared) {
        const okNav = await this.navigateToCourse(tabId, cname);
        if (!okNav) {
          perCourseLog.push('⚠️ ' + cname + ': لم يُعثر على المادة في القائمة');
          continue;
        }
        shared = await this.collectSharedForCourse(tabId, cname, '(' + (i + 1) + '/' + confirmed.length + ') ' + cname, Math.min(95, pct + 8), seenSiteUrls, tenantCtx, true);
      }
      if (shared.circuitBroken || TeamsSafetyBreaker.isTripped()) {
        errs.push('تم إيقاف السحب مؤقتاً لحماية حساب Teams (HTTP ' + (shared.circuitStatus || TeamsSafetyBreaker.status || 401) + ')');
        perCourseLog.push('⚠️ ' + cname + ': إيقاف وقائي لحماية الجلسة');
        break;
      }
      visited++;
      if (shared.siteUrl && !seenSiteUrls.includes(shared.siteUrl.toLowerCase())) {
        seenSiteUrls.push(shared.siteUrl.toLowerCase());
      }
      if (shared.files.length > 0) {
        const coursePdfCount = shared.files.filter((f) => /\.pdf$/i.test(f.name || '')).length;
        totalLectures += shared.files.length;
        totalPdfs += coursePdfCount;
        collectedCourses.push({ name: cname, teamsChannel: cname, files: shared.files, sharePointFrameId: shared.sharePointFrameId });
        if (!collectOnly) {
          const res = await pushSharedInChunks(cname, shared.channelUrl || '', shared.files, shared.sharePointFrameId, shared.folderEntries || []);
          if (res.ok) {
            added += res.addedCount || 0;
            updated += res.updatedCount || 0;
            dupes += res.duplicateCount || 0;
            const flds = Array.from(new Set(shared.files.map((f) => f.folder || 'General'))).slice(0, 4).join('، ');
            perCourseLog.push('✓ ' + cname + ': ' + shared.files.length + ' ملف (' + coursePdfCount + ' PDF · ' + flds + ')');
          } else {
            errs.push(res.error);
            perCourseLog.push('✗ ' + cname + ': ' + res.error);
          }
        }
      } else if (!collectOnly && Array.isArray(shared.folderEntries) && shared.folderEntries.length > 0) {
        const fres = await pushSharedInChunks(cname, shared.channelUrl || '', [], shared.sharePointFrameId, shared.folderEntries);
        if (fres.ok) perCourseLog.push('• ' + cname + ': تم مزامنة ' + shared.folderEntries.length + ' مجلد (بدون ملفات)');
        else { errs.push(fres.error); perCourseLog.push('✗ ' + cname + ': ' + fres.error); }
      } else {
        perCourseLog.push('• ' + cname + ': لم تُرصد ملفات في Shared' + (shared.skipReason ? (' (' + shared.skipReason + ')') : ''));
      }
    }
    return {
      collectedCourses,
      ok: !errs.length || added > 0 || updated > 0 || dupes > 0,
      text: (errs.length ? 'انتهى سحب ملفات المواد مع أخطاء جزئية ⚠️' : 'انتهى سحب ملفات كل المواد ✓') +
        '\n• تم فحص ' + visited + ' من ' + confirmed.length + ' مادة · إجمالي: ' + totalLectures + ' ملف (' + totalPdfs + ' PDF)' +
        '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : '') +
        (errs.length ? '\n• أخطاء (' + errs.length + '): ' + errs[0] : '') +
        (perCourseLog.length ? '\n' + perCourseLog.join('\n') : ''),
      kind: errs.length ? 'err' : 'ok',
    };
  },

  async start(kind, tabId) {
    if (this.state.running) return { ok: false, error: 'توجد عملية مسح جارية بالفعل.' };
    const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses', 'catalogCourses']);
    const excl = new Set((st.excludedCourses || []).map(normCourse).filter(Boolean));
    const confirmed = (Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []).filter((c) => !excl.has(normCourse(c)));
    const catalogTargets = Array.isArray(st.catalogCourses) ? st.catalogCourses : confirmed;
    const isCatalogBatch = kind === 'preview_catalog_diff' || kind === 'publish_catalog_all';
    if (isCatalogBatch && !catalogTargets.length) {
      return { ok: false, error: 'فعّل مادة واحدة على الأقل في خانة «للكتالوج» من الخطوة 1 أولاً.' };
    }
    if (!isCatalogBatch && kind !== 'publish_catalog_open' && kind !== 'scan_shared_open' && kind !== 'publish_diff_confirmed' && !confirmed.length) {
      return { ok: false, error: 'فعّل مادة واحدة على الأقل في خانة «عندي» من الخطوة 1 أولاً.' };
    }

    await TeamsSafetyBreaker.hydrate();
    if (!TeamsSafetyBreaker.reset(false)) {
      return { ok: false, error: 'فترة تهدئة وقائية نشطة بعد HTTP 429 — انتظر دقيقة لحماية حساب Teams ثم أعد المحاولة.' };
    }
    this.stopRequested = false;
    await this.updateState({ running: true, kind, pct: 5, label: 'جاري البدء في الخلفية...', statusText: '', statusKind: '', diffPreview: null });
    updateBadge('...', '#5d69e6');

    const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
    void (async () => {
      try {
        if (kind === 'sweep_posts') {
          const r = await this.runSweepPosts(tabId, confirmed);
          await this.updateState({ running: false, pct: 100, label: 'اكتمل', statusText: r.text, statusKind: r.kind });
        } else if (kind === 'sweep_shared') {
          const r = await this.runSweepShared(tabId, confirmed, { collectOnly: false });
          await this.updateState({ running: false, pct: 100, label: 'اكتمل', statusText: r.text, statusKind: r.kind });
        } else if (kind === 'smart_all') {
          const r1 = await this.runSweepPosts(tabId, confirmed);
          let combined = r1.text;
          let finalKind = r1.kind;
          if (!this.stopRequested) {
            const r2 = await this.runSweepShared(tabId, confirmed, { collectOnly: false });
            combined += '\n\n' + r2.text;
            if (r2.kind === 'err') finalKind = 'err';
          }
          await this.updateState({ running: false, pct: 100, label: 'اكتمل', statusText: combined, statusKind: finalKind });
        } else if (kind === 'preview_catalog_diff') {
          const cfg = await getConfig();
          const targetBase = (cfg.catalogUrl || cfg.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, '');
          const r = await this.runSweepShared(tabId, catalogTargets, { collectOnly: true });
          await this.updateState({ pct: 88, label: 'مقارنة الملفات المسحوبة مع الكتالوج الحالي...' });
          const remoteCourses = isAllowedCatalogUrl(targetBase) ? await fetchRemoteCatalogCourses(targetBase, cfg) : [];
          if (!remoteCourses) throw new Error(CATALOG_READ_ERROR);
          const diff = computeCatalogDiffLocal(r.collectedCourses, remoteCourses);
          this.pendingDiffBatch = { tabId, courses: r.collectedCourses, diff };
          try {
            const slim = r.collectedCourses.map((c) => ({ ...c, files: c.files.map(({ previewBase64, previewMime, ...f }) => f) }));
            await chrome.storage.session.set({ pendingDiffBatch: { tabId, courses: slim } });
          } catch {}
          const summaryLines = diff.courses.map((c) => {
            const tag = c.isNewCourse ? ' [مادة جديدة]' : '';
            return '• ' + c.name + tag + ': +' + c.newFiles.length + ' جديد (' + c.newPdfCount + ' PDF)' + (c.alreadySyncedCount ? ' · ' + c.alreadySyncedCount + ' موجود' : '');
          });
          await this.updateState({
            running: false,
            pct: 100,
            label: 'معاينة الفروقات جاهزة',
            diffPreview: {
              totalNewCourses: diff.totalNewCourses,
              totalNewFiles: diff.totalNewFiles,
              totalNewPdfs: diff.totalNewPdfs,
              totalAlreadySynced: diff.totalAlreadySynced,
              lines: summaryLines,
            },
            statusText: diff.totalNewFiles > 0 || diff.totalNewCourses > 0
              ? ('جاهز للنشر: +' + diff.totalNewFiles + ' ملف جديد (' + diff.totalNewPdfs + ' PDF) · ' + diff.totalAlreadySynced + ' موجود بالفعل في الكتالوج.')
              : ('الكتالوج محدّث بالكامل ✓ (' + diff.totalAlreadySynced + ' ملف موجود مسبقاً).'),
            statusKind: 'ok',
          });
        } else if (kind === 'scan_shared_open') {
          await this.updateState({ pct: 18, label: 'فتح تبويب Shared وقراءة كل المجلدات الفرعية بإيقاع بشري آمن...' });
          let visibleCourse = '';
          try {
            const hdrRes = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
            visibleCourse = (hdrRes && hdrRes[0] && hdrRes[0].result) || '';
          } catch {}
          const shared = await this.collectSharedForCourse(tabId, visibleCourse, 'سحب ملفات القناة الحالية', 35, []);
          const cname = shared.activeCourse || 'SharePoint';
          if (shared.circuitBroken || TeamsSafetyBreaker.isTripped()) {
            await this.updateState({
              running: false,
              pct: 0,
              label: 'تم الإيقاف الوقائي',
              statusText: 'تم إيقاف السحب مؤقتاً لحماية حساب Teams (استجابة ' + (shared.circuitStatus || TeamsSafetyBreaker.status || 401) + '). انتظر قليلاً وتأكد أن الجلسة فعّالة ثم أعد المحاولة.',
              statusKind: 'err',
            });
          } else if (!shared.files.length && Array.isArray(shared.folderEntries) && shared.folderEntries.length > 0) {
            const fres = await executePushSync({
              type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
              sourceTabId: tabId, sharePointFrameId: shared.sharePointFrameId,
              channelUrl: shared.channelUrl || '', confirmedCoursesOnly: true,
              courses: shared.activeCourse ? [shared.activeCourse] : [], items: [],
              sharedFiles: [], sharedFolders: shared.folderEntries.slice(0, 300), force: true,
            });
            if (!fres.ok) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشلت مزامنة المجلدات:\n' + (fres.error || 'خطأ غير معروف'), statusKind: 'err' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                label: 'اكتمل',
                statusText: 'تمت مزامنة ' + shared.folderEntries.length + ' مجلد داخل Shared لـ «' + cname + '» (لا توجد ملفات حالياً) ✓',
                statusKind: 'ok',
              });
            }
          } else if (!shared.files.length) {
            await this.updateState({
              running: false,
              pct: 0,
              statusText: shared.skipReason
                ? ('تعذر سحب ملفات «' + cname + '»:\n• ' + shared.skipReason)
                : 'لم يتم العثور على ملفات داخل Shared لهذه القناة.\n• تأكد أن تبويب Shared مفتوح وظاهر فيه قائمة الملفات.\n• لو تستخدم Brave وتظهر أيقونة Shields مفعّلة على SharePoint أو Teams، جرّب إيقافها للموقع ثم أعد المحاولة.',
              statusKind: 'err',
            });
          } else {
            const pdfCount = shared.files.filter((f) => /\.pdf$/i.test(f.name || '')).length;
            const folderList = Array.from(new Set([...(shared.folders || []), ...shared.files.map((f) => f.folder || 'General')])).filter(Boolean);
            let added = 0, updated = 0, dupes = 0, sentFiles = 0, errMsg = '';
            for (let off = 0; off < shared.files.length; off += 40) {
              if (this.stopRequested) break;
              const chunk = shared.files.slice(off, off + 40);
              const pct = Math.min(96, Math.round(55 + ((off + chunk.length) / shared.files.length) * 40));
              await this.updateState({ pct, label: 'إرسال ' + Math.min(off + chunk.length, shared.files.length) + ' / ' + shared.files.length + ' ملف إلى مسار...' });
              const res = await executePushSync({
                type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
                sourceTabId: tabId, sharePointFrameId: shared.sharePointFrameId,
                channelUrl: shared.channelUrl || '', confirmedCoursesOnly: true,
                courses: shared.activeCourse ? [shared.activeCourse] : [], items: [], sharedFiles: chunk, sharedFolders: off === 0 ? (shared.folderEntries || []).slice(0, 300) : [], force: true,
              });
              if (!res.ok) { errMsg = res.error || 'فشلت المزامنة.'; break; }
              sentFiles += chunk.length;
              added += res.addedCount || 0;
              updated += res.updatedCount || 0;
              dupes += res.duplicateCount || 0;
            }
            if (errMsg) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشلت المزامنة:\n' + errMsg, statusKind: 'err' });
            } else if (this.stopRequested) {
              await this.updateState({
                running: false,
                pct: 0,
                label: 'تم الإيقاف',
                statusText: 'تم إيقاف سحب ملفات Shared\n• تم إرسال: ' + sentFiles + ' من ' + shared.files.length + ' ملف · جديد: ' + added,
                statusKind: 'err',
              });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                label: 'اكتمل',
                statusText: 'تم سحب ملفات Shared ✓\n• المادة: ' + cname +
                  '\n• إجمالي: ' + shared.files.length + ' ملف (' + pdfCount + ' PDF)' +
                  (folderList.length ? '\n• المجلدات: ' + folderList.slice(0, 6).join('، ') : '') +
                  '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : ''),
                statusKind: 'ok',
              });
            }
          }
        } else if (kind === 'publish_catalog_open') {
          await this.updateState({ pct: 25, label: 'قراءة المحاضرات والـ PDF من القناة الحالية...' });
          let visibleCourse = '';
          try {
            const hdrRes = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
            visibleCourse = (hdrRes && hdrRes[0] && hdrRes[0].result) || '';
          } catch {}
          const shared = await this.collectSharedForCourse(tabId, visibleCourse, 'نشر للكتالوج', 55);
          const cname = shared.activeCourse || 'مادة Teams';
          if (shared.circuitBroken || TeamsSafetyBreaker.isTripped()) {
            await this.updateState({
              running: false,
              pct: 0,
              label: 'تم الإيقاف الوقائي',
              statusText: 'تم إيقاف النشر مؤقتاً لحماية حساب Teams (HTTP ' + (shared.circuitStatus || TeamsSafetyBreaker.status || 401) + ').',
              statusKind: 'err',
            });
          } else if (!shared.files.length) {
            await this.updateState({ running: false, pct: 0, statusText: 'لم يُعثر على ملفات في Shared لهذه المادة للنشر.', statusKind: 'err' });
          } else {
            const res = await publishCoursesChunkedToCatalog(
              [{ name: cname, teamsChannel: cname, files: shared.files, sharePointFrameId: shared.sharePointFrameId }],
              tabId,
              { diffOnly: true, onProgress: (pct, label) => { void this.updateState({ pct, label }); } }
            );
            if (!res.ok) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشل النشر في الكتالوج:\n' + res.error, statusKind: 'err' });
            } else if (res.alreadyUpToDate) {
              await this.updateState({ running: false, pct: 100, statusText: 'المادة «' + cname + '» محدّثة بالفعل في الكتالوج ✓ (تخطي ' + res.skippedExisting + ' ملف موجود).', statusKind: 'ok' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                statusText: 'تم النشر في كتالوج مسار بنجاح ✓ (الإصدار v' + (res.catalogVersion || '?') + ')' +
                  '\n• المادة: ' + cname +
                  '\n• محاضرات جديدة: ' + (res.stats?.lecturesAdded || 0) + ' · PDF: ' + (res.stats?.pdfsAdded || 0) +
                  (res.skippedExisting ? '\n• تم تخطي ' + res.skippedExisting + ' ملف موجود مسبقاً' : ''),
                statusKind: 'ok',
              });
            }
          }
        } else if (kind === 'publish_catalog_all') {
          const r = await this.runSweepShared(tabId, catalogTargets, { collectOnly: true });
          if (!r.collectedCourses.length) {
            await this.updateState({ running: false, pct: 0, statusText: 'لم تُرصد ملفات للنشر في الكتالوج.', statusKind: 'err' });
          } else {
            const res = await publishCoursesChunkedToCatalog(r.collectedCourses, tabId, {
              diffOnly: true,
              onProgress: (pct, label) => { void this.updateState({ pct: Math.min(99, 75 + Math.round(pct * 0.24)), label }); },
            });
            if (!res.ok) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشل النشر في الكتالوج:\n' + res.error, statusKind: 'err' });
            } else if (res.alreadyUpToDate) {
              await this.updateState({ running: false, pct: 100, statusText: 'كل المواد محدّثة بالفعل في الكتالوج ✓ (' + res.skippedExisting + ' ملف موجود مسبقاً).', statusKind: 'ok' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                statusText: 'تم نشر الجديد في كتالوج مسار ✓ (الإصدار v' + (res.catalogVersion || '?') + ')' +
                  '\n• مواد جديدة: ' + (res.stats?.coursesCreated || 0) + ' · محاضرات جديدة: ' + (res.stats?.lecturesAdded || 0) + ' · PDF: ' + (res.stats?.pdfsAdded || 0) +
                  (res.skippedExisting ? '\n• تخطي ' + res.skippedExisting + ' ملف موجود مسبقاً · ' + (res.batchesSent || 1) + ' دفعة رفع' : ''),
                statusKind: 'ok',
              });
            }
          }
        } else if (kind === 'publish_diff_confirmed') {
          const batch = this.pendingDiffBatch || (await chrome.storage.session.get('pendingDiffBatch')).pendingDiffBatch;
          if (!batch || !batch.courses || !batch.courses.length) {
            await this.updateState({ running: false, pct: 0, statusText: 'لا توجد معاينة محفوظة — اضغط «معاينة الجديد» أولاً.', statusKind: 'err' });
          } else {
            const res = await publishCoursesChunkedToCatalog(batch.courses, batch.tabId, {
              diffOnly: true,
              onProgress: (pct, label) => { void this.updateState({ pct, label }); },
            });
            this.pendingDiffBatch = null;
            if (res.ok) await chrome.storage.session.remove('pendingDiffBatch');
            if (!res.ok) {
              await this.updateState({ running: false, pct: 0, diffPreview: null, statusText: 'فشل النشر في الكتالوج:\n' + res.error, statusKind: 'err' });
            } else if (res.alreadyUpToDate) {
              await this.updateState({ running: false, pct: 100, diffPreview: null, statusText: 'كل الملفات موجودة بالفعل في الكتالوج ✓', statusKind: 'ok' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                diffPreview: null,
                statusText: 'تم نشر الجديد فقط بنجاح ✓ (الإصدار v' + (res.catalogVersion || '?') + ')' +
                  '\n• محاضرات جديدة: ' + (res.stats?.lecturesAdded || 0) + ' · PDF: ' + (res.stats?.pdfsAdded || 0) +
                  (res.skippedExisting ? ' · تخطي ' + res.skippedExisting + ' مكرر' : ''),
                statusKind: 'ok',
              });
            }
          }
        }
      } catch (e) {
        await this.updateState({ running: false, pct: 0, statusText: 'خطأ أثناء التنفيذ: ' + (e && e.message ? e.message : String(e)), statusKind: 'err' });
      } finally {
        clearInterval(keepAlive);
        if (!this.stopRequested && this.state.statusText) {
          try {
            chrome.notifications.create({
              type: 'basic',
              iconUrl: 'icon128.png',
              title: this.state.statusKind === 'err' ? 'مسار: العملية فيها مشكلة' : 'مسار: العملية خلصت',
              message: this.state.statusText.slice(0, 220),
            });
          } catch {}
        }
        updateBadge(badgeCount ? String(badgeCount) : '', '#197a5a');
      }
    })();

    return { ok: true, started: true };
  },
};

// Restore the last job (and its catalog preview) after the worker is restarted
chrome.storage.local.get(['activeJob']).then(({ activeJob }) => {
  if (!activeJob || SweepRunner.state.updatedAt) return;
  SweepRunner.state = activeJob.running
    ? { ...activeJob, running: false, statusText: 'توقفت العملية السابقة قبل أن تكتمل. شغّلها مرة أخرى.', statusKind: 'err' }
    : activeJob;
});

// =========================================================
// CONTEXT MENUS & LIFECYCLE
// =========================================================
function setupContextMenus() {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'masar-clip-selection',
        title: 'أضف النص المحدد إلى مسار',
        contexts: ['selection'],
      });
      chrome.contextMenus.create({
        id: 'masar-save-link-pdf',
        title: 'حفظ الرابط / PDF في مكتبة مسار',
        contexts: ['link', 'page'],
      });
    });
  } catch {}
}

chrome.runtime.onInstalled.addListener(() => {
  void getConfig();
  setupContextMenus();
});
chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const cfg = await getConfig();
  if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) return;
  const pageTitle = String((tab && tab.title) || 'Web Clipper').slice(0, 120);
  const pageUrl = String((tab && tab.url) || '');

  if (info.menuItemId === 'masar-clip-selection' && info.selectionText) {
    const sel = String(info.selectionText || '').trim().slice(0, 2500);
    if (!sel) return;
    const title = sel.split('\n')[0].trim().slice(0, 140) || pageTitle;
    try {
      const resp = await fetch(cfg.appUrl + '/api/sync/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
        body: JSON.stringify({
          sourceType: 'teams',
          sourceName: pageTitle,
          activeCourse: '',
          channelUrl: pageUrl,
          confirmedCoursesOnly: true,
          courses: [],
          structuredItems: [{
            externalMessageId: 'clip:' + simpleHash(pageUrl + '|' + sel.slice(0, 200)),
            title,
            type: 'announcement',
            notes: sel,
            originalMessage: sel,
            attachmentUrls: pageUrl.startsWith('https://') ? [pageUrl] : [],
            manualClip: true,
            structured: true,
          }],
        }),
      });
      if (resp.ok) {
        badgeCount++;
        updateBadge(String(badgeCount), '#197a5a');
        await appendSyncLog({ kind: 'clip', title, detail: 'أُضيف عبر كليك يمين' });
      }
    } catch {}
    return;
  }

  if (info.menuItemId === 'masar-save-link-pdf') {
    const targetUrl = String(info.linkUrl || info.pageUrl || '').trim();
    if (!targetUrl.startsWith('https://')) return;
    let guessName = 'saved.pdf';
    try {
      const p = new URL(targetUrl);
      const seg = decodeURIComponent(p.pathname.split('/').pop() || '');
      if (seg) guessName = seg.slice(0, 120);
    } catch {}
    if (/\.pdf(\?|$|#)/i.test(targetUrl) || /\.pdf$/i.test(guessName)) {
      await PdfDownloadQueue.enqueue([{ name: guessName, url: targetUrl, course: 'General' }], tab ? tab.id : null);
    } else {
      try {
        await fetch(cfg.appUrl + '/api/sync/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
          body: JSON.stringify({
            sourceType: 'teams',
            sourceName: pageTitle,
            channelUrl: pageUrl,
            confirmedCoursesOnly: true,
            courses: [],
            structuredItems: [{
              externalMessageId: 'link:' + simpleHash(targetUrl),
              title: guessName || pageTitle,
              type: 'material',
              notes: 'رابط محفوظ من المتصفح: ' + targetUrl,
              attachmentUrls: [targetUrl],
              manualClip: true,
              structured: true,
            }],
          }),
        });
        await appendSyncLog({ kind: 'clip', title: guessName || pageTitle, detail: 'رابط محفوظ' });
      } catch {}
    }
  }
});

// =========================================================
// MESSAGE ROUTER
// =========================================================
function isAuthorizedPopupSender(sender) {
  const popupUrl = chrome.runtime.getURL('popup.html');
  return Boolean(
    sender &&
    sender.id === chrome.runtime.id &&
    !sender.tab &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(popupUrl)
  );
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'MASAR_GET_CONFIG') {
    getConfig().then(async (cfg) => {
      if (cfg.appUrl && !isAllowedLocalAppUrl(cfg.appUrl)) {
        cfg.appUrl = 'http://127.0.0.1:47821';
      }
      if (cfg.appUrl && cfg.syncToken) {
        try {
          const r = await fetch(cfg.appUrl + '/api/sync/config', {
            headers: { Authorization: 'Bearer ' + cfg.syncToken },
          });
          if (r.ok) {
            const remote = await r.json();
            if (Array.isArray(remote.monitoredWhatsAppGroups)) {
              cfg.remoteWaGroups = remote.monitoredWhatsAppGroups;
              await chrome.storage.local.set({ remoteWaGroups: cfg.remoteWaGroups });
            }
            if (Array.isArray(remote.desktopCourses)) cfg.desktopCourses = remote.desktopCourses;
            cfg.autoDownloadPdfs = remote.autoDownloadPdfs !== false;
            cfg.maxAutoPdfMb = Number(remote.maxAutoPdfMb || 25);
            cfg.reviewPendingCount = Number(remote.reviewPendingCount || 0);
            cfg.pdfCount = Number(remote.pdfCount || 0);
            cfg.desktopOnline = true;
          }
        } catch {
          cfg.desktopOnline = false;
        }
      }
      const safeCfg = { ...cfg, hasAdminPasscode: Boolean(cfg.adminPasscode) };
      // SECURITY: Never expose syncToken or adminPasscode to web page content scripts!
      if (!isAuthorizedPopupSender(sender)) {
        delete safeCfg.syncToken;
        delete safeCfg.adminPasscode;
      }
      safeCfg.pdfQueueStats = { ...PdfDownloadQueue.stats };
      safeCfg.activeJob = { ...SweepRunner.state };
      sendResponse(safeCfg);
    });
    return true;
  }

  if (msg.type === 'MASAR_GET_STATUS') {
    getConfig().then((cfg) => {
      sendResponse({
        ok: true,
        pdfQueueStats: { ...PdfDownloadQueue.stats },
        activeJob: { ...SweepRunner.state },
        syncLog: cfg.syncLog || [],
      });
    });
    return true;
  }

  if (msg.type === 'MASAR_RETRY_FAILED_PDFS') {
    PdfDownloadQueue.retryFailed().then((r) => sendResponse({ ...r, pdfQueueStats: { ...PdfDownloadQueue.stats } }));
    return true;
  }

  if (msg.type === 'MASAR_START_JOB') {
    if (!isAuthorizedPopupSender(sender)) {
      sendResponse({ ok: false, error: 'غير مصرح ببدء المهمة من خارج نافذة الإضافة.' });
      return;
    }
    SweepRunner.start(msg.kind, msg.tabId).then((r) => sendResponse(r));
    return true;
  }

  if (msg.type === 'MASAR_STOP_JOB') {
    if (!isAuthorizedPopupSender(sender)) {
      sendResponse({ ok: false, error: 'غير مصرح بإيقاف المهمة من خارج نافذة الإضافة.' });
      return;
    }
    SweepRunner.stopRequested = true;
    void SweepRunner.updateState({ label: 'جاري الإيقاف...' });
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'MASAR_GET_REVIEW_SUMMARY') {
    getConfig().then(async (cfg) => {
      if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) { sendResponse({ ok: false, pendingCount: 0, items: [] }); return; }
      try {
        const r = await fetch(cfg.appUrl + '/api/sync/review-summary', {
          headers: { Authorization: 'Bearer ' + cfg.syncToken },
        });
        if (!r.ok) { sendResponse({ ok: false, pendingCount: 0, items: [] }); return; }
        const data = await r.json();
        sendResponse(data);
      } catch {
        sendResponse({ ok: false, pendingCount: 0, items: [] });
      }
    });
    return true;
  }

  if (msg.type === 'MASAR_ENQUEUE_PDFS') {
    const tid = (sender && sender.tab && sender.tab.id) || null;
    PdfDownloadQueue.enqueue(msg.files || [], tid).then((res) => sendResponse(res));
    return true;
  }

  if (msg.type === 'MASAR_UPLOAD_PDF') {
    (async () => {
      const cfg = await getConfig();
      if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) { sendResponse({ ok: false, error: 'مسار غير متصل' }); return; }
      try {
        const resp = await fetch(cfg.appUrl + '/api/sync/files/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
          body: JSON.stringify({
            fileName: msg.fileName || 'document.pdf',
            courseName: msg.courseName || 'General',
            taskId: msg.taskId || '',
            sourceUrl: msg.sourceUrl || '',
            sourceType: msg.sourceType || 'whatsapp',
            caption: msg.caption || '',
            base64Data: msg.base64Data || '',
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data.ok) {
          PdfDownloadQueue.stats.downloaded++;
          await PdfDownloadQueue.persistStats();
          await appendSyncLog({
            kind: 'pdf_ok',
            title: msg.fileName || 'PDF',
            detail: data.scheduleQueued ? 'اكتشف جدول امتحانات!' : ('مكتبة مسار (' + (data.pageCount || 0) + ' ص)'),
          });
        }
        sendResponse(data);
      } catch {
        sendResponse({ ok: false, error: 'تعذر رفع ملف الـ PDF لمسار.' });
      }
    })();
    return true;
  }

  if (msg.type === 'MASAR_PUSH_SYNC') {
    executePushSync(msg, sender).then((res) => sendResponse(res));
    return true;
  }

  if (msg.type === 'MASAR_AUTO_DEEP_SHARED') {
    const senderUrl = typeof (sender && sender.url) === 'string' ? sender.url : '';
    const tabId = sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null;
    if (!sender || sender.id !== chrome.runtime.id || tabId == null || !isAllowedTeamsOrSpSenderUrl(senderUrl)) {
      sendResponse({ ok: false, error: 'مصدر غير مصرح به.' });
      return;
    }
    if (SweepRunner.state.running || autoDeepSharedBusy || TeamsSafetyBreaker.isTripped()) {
      sendResponse({ ok: false, skipped: true });
      return;
    }
    // Acquire lock synchronously BEFORE any await to eliminate TOCTOU races across frames!
    autoDeepSharedBusy = true;
    sendResponse({ ok: true, accepted: true });
    void (async () => {
      try {
        await TeamsSafetyBreaker.hydrate();
        if (SweepRunner.state.running || TeamsSafetyBreaker.isTripped()) return;
        const cfg = await getConfig();
        if (!cfg || !cfg.autoSync) return;
        const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses', 'catalogCourses']);
        const excl = new Set((Array.isArray(st.excludedCourses) ? st.excludedCourses : []).map(normCourse).filter(Boolean));
        const confirmed = (Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []).filter((c) => !excl.has(normCourse(c)));
        if (!confirmed.length) return;

        let candidate = '';
        try {
          const hdrRes = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
          candidate = (hdrRes && hdrRes[0] && hdrRes[0].result) || '';
        } catch {}
        let senderHost = '';
        try { senderHost = new URL(senderUrl).hostname.toLowerCase(); } catch {}
        const isTeamsSender = /^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(senderHost);
        if (!candidate && isTeamsSender) candidate = String(msg.courseName || '').trim();
        const candNorm = normCourse(candidate);
        if (candNorm.length < 3) return;

        const cStop = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course']);
        const cToks = (s) => normCourse(s).split(' ').filter((t) => t.length >= 3 && !cStop.has(t));
        const candToks = cToks(candidate);
        const matchedCourse = confirmed.find((c) => {
          const cn = normCourse(c);
          if (!cn) return false;
          if (cn === candNorm || cn.includes(candNorm) || candNorm.includes(cn)) return true;
          const ct = cToks(c);
          if (!ct.length || !candToks.length) return false;
          const sharedToks = ct.filter((tk) => candToks.includes(tk)).length;
          return (ct.length === 1 && sharedToks === 1) || sharedToks >= Math.min(2, ct.length);
        }) || '';
        if (!matchedCourse) return;

        const cdKey = normCourse(matchedCourse);
        try {
          const sCooldown = await chrome.storage.session.get('masarAutoDeepCooldown');
          if (sCooldown && sCooldown.masarAutoDeepCooldown && typeof sCooldown.masarAutoDeepCooldown === 'object') {
            for (const [k, v] of Object.entries(sCooldown.masarAutoDeepCooldown)) {
              if (!autoDeepSharedCooldown.has(k) && Number(v) > 0) autoDeepSharedCooldown.set(k, Number(v));
            }
          }
        } catch {}
        const lastAt = autoDeepSharedCooldown.get(cdKey) || 0;
        if ((Date.now() - lastAt) < 5 * 60 * 1000) return;

        const setCooldown = async (ts) => {
          if (autoDeepSharedCooldown.size > 50) {
            const oldestKey = autoDeepSharedCooldown.keys().next().value;
            if (oldestKey !== undefined) autoDeepSharedCooldown.delete(oldestKey);
          }
          autoDeepSharedCooldown.set(cdKey, ts);
          try {
            await chrome.storage.session.set({ masarAutoDeepCooldown: Object.fromEntries(autoDeepSharedCooldown.entries()) });
          } catch {}
        };

        await sleep(1500);
        if (SweepRunner.state.running || TeamsSafetyBreaker.isTripped()) return;
        const knownAll = Array.from(new Set([
          ...confirmed,
          ...(Array.isArray(st.catalogCourses) ? st.catalogCourses : []),
          ...(Array.isArray(st.excludedCourses) ? st.excludedCourses : []),
        ].map((x) => String(x || '').trim()).filter((x) => x.length >= 3)));
        const otherCourseNames = knownAll.filter((c) => normCourse(c) !== cdKey);
        // Passive auto-crawl MUST be REST-only (never scrape DOM or hijack scroll position!)
        let scan = await SweepRunner.scanSharedAcrossFrames(tabId, matchedCourse, [], false, otherCourseNames, true);
        if (scan.circuitBroken || TeamsSafetyBreaker.isTripped()) return;
        if (!scan.usedRest || (!scan.files.length && !scan.discoveredFolders.length)) {
          const direct = await SweepRunner.tryDirectTenantCrawlForCourse(tabId, matchedCourse, otherCourseNames);
          if (direct && direct.circuitBroken) return;
          if (direct && direct.usedRest && (direct.files.length || (direct.folderEntries && direct.folderEntries.length))) {
            scan = { ...direct, discoveredFolders: direct.folderEntries || direct.discoveredFolders || [] };
          }
        }
        if (!scan.usedRest || (!scan.files.length && !scan.discoveredFolders.length)) {
          // Record a 60s backoff so empty/DOM-only/stale tabs don't re-scan every pathname tweak
          await setCooldown(Date.now() - 4 * 60 * 1000);
          return;
        }
        await setCooldown(Date.now());

        let added = 0;
        if (!scan.files.length && scan.discoveredFolders.length > 0) {
          const res = await executePushSync({
            type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: matchedCourse, activeCourse: matchedCourse,
            sourceTabId: tabId, sharePointFrameId: scan.sharePointFrameId,
            channelUrl: scan.channelUrl || '', confirmedCoursesOnly: true, courses: [matchedCourse],
            items: [], sharedFiles: [], sharedFolders: scan.discoveredFolders.slice(0, 300), force: false,
          });
          if (res && res.ok) added += Number(res.addedCount || 0);
        } else {
          for (let off = 0; off < scan.files.length; off += 40) {
            const chunk = scan.files.slice(off, off + 40);
            const res = await executePushSync({
              type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: matchedCourse, activeCourse: matchedCourse,
              sourceTabId: tabId, sharePointFrameId: scan.sharePointFrameId,
              channelUrl: scan.channelUrl || '', confirmedCoursesOnly: true, courses: [matchedCourse],
              items: [], sharedFiles: chunk, sharedFolders: off === 0 ? scan.discoveredFolders.slice(0, 300) : [], force: false,
            });
            if (res && res.ok) added += Number(res.addedCount || 0);
          }
        }
        if (added > 0) {
          badgeCount += added;
          updateBadge(String(badgeCount), '#197a5a');
        }
        await appendSyncLog({
          kind: 'auto_shared',
          title: 'مسح عميق تلقائي: ' + matchedCourse.slice(0, 40),
          detail: scan.files.length + ' ملف' + (scan.discoveredFolders.length ? (' · ' + scan.discoveredFolders.length + ' مجلد') : '') + (added ? (' · جديد ' + added) : ''),
        });
      } catch {}
      finally {
        autoDeepSharedBusy = false;
      }
    })();
    return;
  }

  if (msg.type === 'MASAR_PUBLISH_CATALOG') {
    if (!isAuthorizedPopupSender(sender)) {
      sendResponse({ ok: false, error: 'غير مصرح بتنفيذ نشر الكتالوج من خارج نافذة الإضافة.' });
      return;
    }
    const sourceTabId = (typeof msg.sourceTabId === 'number' ? msg.sourceTabId : null) || (sender && sender.tab && sender.tab.id) || null;
    publishCoursesChunkedToCatalog(msg.courses || [], sourceTabId, { diffOnly: msg.diffOnly !== false })
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false, error: 'تعذر الاتصال بخادم الكتالوج.' }));
    return true;
  }

  if (msg.type === 'MASAR_WA_PUBLISH_TO_CATALOG') {
    (async () => {
      try {
        const senderUrl = String((sender && sender.url) || '');
        if (!sender || sender.id !== chrome.runtime.id || !senderUrl.startsWith('https://web.whatsapp.com/')) {
          sendResponse({ ok: false, error: 'مصدر غير مصرح به.' });
          return;
        }
        const cfg = await getConfig();
        const targetBase = (cfg.catalogUrl || cfg.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, '');
        if (!isAllowedCatalogUrl(targetBase)) {
          sendResponse({ ok: false, error: 'اضبط رابط الكتالوج في إعدادات الإضافة أولاً.' });
          return;
        }
        if (!cfg.adminPasscode) {
          sendResponse({ ok: false, error: 'أدخل كلمة مرور الأدمن في إعدادات الإضافة أولاً.' });
          return;
        }
        const courseName = String(msg.courseName || msg.groupName || 'تنبيهات الدفعة').trim().slice(0, 120);
        const title = String(msg.title || 'تحديث من واتساب').trim().slice(0, 180);
        const notes = String(msg.notes || '').trim().slice(0, 1000);
        const files = [];
        if (msg.fileName && (msg.base64Data || msg.fileUrl)) {
          files.push({
            name: String(msg.fileName).trim().slice(0, 140),
            url: msg.fileUrl || '',
            mimeType: msg.mimeType || 'application/pdf',
            base64Data: msg.base64Data || '',
          });
        }
        const headers = { 'Content-Type': 'application/json', 'X-Masar-Admin-Passcode': cfg.adminPasscode };
        if (cfg.syncToken && isAllowedLocalAppUrl(targetBase)) {
          headers.Authorization = 'Bearer ' + cfg.syncToken;
        }
        const resp = await fetch(targetBase + '/api/catalog/import-from-extension', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            courses: [{
              name: courseName,
              teamsChannel: courseName,
              lectures: [{ title, folder: 'WhatsApp', notes, files }],
            }],
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          sendResponse({ ok: false, error: data.error || 'رفض الخادم النشر (' + resp.status + ')' });
          return;
        }
        await appendSyncLog({
          kind: 'catalog',
          title: 'واتساب → كتالوج: ' + title.slice(0, 40),
          detail: courseName + ' (v' + (data.catalogVersion || '?') + ')',
        });
        sendResponse({ ok: true, catalogVersion: data.catalogVersion });
      } catch {
        sendResponse({ ok: false, error: 'تعذر الاتصال بخادم الكتالوج.' });
      }
    })();
    return true;
  }
});
"""

    popup_html = f"""<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>مسار — المزامنة التلقائية</title>
  <style>
    :root {{
      --bg:#0d0f16; --surface:#151822; --lift:#1b1f2c; --edge:#272c3c;
      --text:#f3f5fd; --sub:#9aa3bc; --muted:#77819c; --brand:#5d69e6;
      --brand-h:#6d78f2; --accent:#a4afff; --good:#59daba; --bad:#ff7d88;
    }}
    * {{ box-sizing:border-box; margin:0; padding:0; }}
    body {{
      font-family:"Segoe UI", Tahoma, sans-serif;
      width:405px; max-width:100%; background:var(--bg); color:var(--text);
      padding:14px; font-size:12.5px; line-height:1.45;
    }}
    .topbar {{
      display:flex; align-items:center; justify-content:space-between; gap:8px;
      margin-bottom:12px; padding-bottom:11px; border-bottom:1px solid var(--edge);
    }}
    .brand {{ display:flex; align-items:center; gap:9px; min-width:0; }}
    .logo {{
      width:32px; height:32px; border-radius:10px; background:var(--surface);
      border:1px solid var(--edge); display:grid; place-items:center; flex-shrink:0;
    }}
    .brand h1 {{ font-size:14.5px; font-weight:700; letter-spacing:-.2px; }}
    .brand small {{ display:block; font-size:10.3px; color:var(--sub); }}
    .top-actions {{ display:flex; align-items:center; gap:5px; flex-shrink:0; }}
    .conn-pill {{
      display:inline-flex; align-items:center; gap:5px; padding:4px 8px;
      border-radius:999px; font-size:10.2px; font-weight:600;
      background:#1b1f2c; border:1px solid var(--edge); color:var(--sub);
    }}
    .conn-pill.ok {{ background:#112922; border-color:#205745; color:var(--good); }}
    .conn-pill.err {{ background:#2a171f; border-color:#612d3c; color:var(--bad); }}
    .dot {{ width:7px; height:7px; border-radius:50%; background:currentColor; }}
    .side-btn {{
      padding:4px 7px; border-radius:8px; font-size:10.2px; font-weight:600;
      background:var(--lift); color:var(--accent); border:1px solid var(--edge);
    }}
    .side-btn:hover {{ background:#23293a; border-color:#49549c; }}

    .step-card {{
      background:var(--surface); border:1px solid var(--edge); border-radius:13px;
      padding:11px 12px; margin-bottom:9px;
    }}
    .step-head {{
      display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:7px;
    }}
    .step-title {{ display:flex; align-items:center; gap:8px; font-size:12.5px; font-weight:700; }}
    .num {{
      width:22px; height:22px; border-radius:7px; background:#23294d; color:var(--accent);
      font-size:11.5px; font-weight:800; display:grid; place-items:center; flex-shrink:0;
    }}
    .pill {{
      font-size:10.5px; font-weight:600; padding:2px 8px; border-radius:999px;
      background:var(--lift); color:var(--sub); border:1px solid var(--edge);
    }}
    .pill.good {{ background:#112922; color:var(--good); border-color:#205745; }}
    .desc {{ font-size:11px; color:var(--sub); margin-bottom:8px; }}
    .btn-row {{ display:grid; grid-template-columns:1fr auto; gap:6px; }}
    .btn-row.single {{ grid-template-columns:1fr; }}
    .btn-row.tri {{ grid-template-columns:1fr 1fr auto; gap:5px; }}

    button {{
      font-family:inherit; border:0; border-radius:9px; padding:8px 11px;
      font-size:11.6px; font-weight:600; cursor:pointer;
      display:inline-flex; align-items:center; justify-content:center; gap:6px;
      transition:background .15s, border-color .15s, opacity .15s;
    }}
    button:disabled {{ opacity:.5; cursor:wait; }}
    .btn-primary {{ background:var(--brand); color:#fff; }}
    .btn-primary:hover:not(:disabled) {{ background:var(--brand-h); }}
    .btn-good {{ background:#197a5a; color:#fff; }}
    .btn-good:hover:not(:disabled) {{ background:#1f8f6a; }}
    .btn-soft {{ background:#202748; color:var(--accent); border:1px solid #3d487e; }}
    .btn-soft:hover:not(:disabled) {{ background:#283159; }}
    .btn-outline {{ background:var(--lift); color:var(--text); border:1px solid var(--edge); }}
    .btn-outline:hover:not(:disabled) {{ background:#23293a; border-color:#3d445c; }}
    .btn-danger {{ background:#4a1d2a; color:var(--bad); border:1px solid #7d3245; }}
    .btn-link {{ background:transparent; color:var(--accent); padding:2px 6px; font-size:11px; }}

    .queue-bar {{
      display:flex; align-items:center; justify-content:space-between; gap:8px;
      margin-top:8px; padding:6px 9px; border-radius:8px;
      background:#121625; border:1px solid var(--edge); font-size:10.8px; color:var(--sub);
    }}
    .queue-bar strong {{ color:var(--text); }}
    .queue-bar .fail-txt {{ color:var(--bad); font-weight:700; }}

    .diff-box {{
      display:none; margin-top:8px; padding:8px 9px; border-radius:9px;
      background:#0e1718; border:1px solid #205745; font-size:11px;
    }}
    .diff-lines {{
      max-height:110px; overflow-y:auto; margin:6px 0 8px;
      color:#b8e7d6; white-space:pre-line; line-height:1.5;
    }}

    .checklist-box {{
      margin-top:8px; padding-top:8px; border-top:1px solid var(--edge); display:none;
    }}
    .list {{
      max-height:135px; overflow-y:auto; background:var(--bg);
      border:1px solid var(--edge); border-radius:9px; padding:4px 8px; margin:6px 0 8px;
    }}
    .item {{
      display:flex; align-items:center; gap:7px; padding:5px 2px;
      font-size:11.6px; border-bottom:1px solid #181c28;
    }}
    .item:last-child {{ border-bottom:0; }}
    .item-toggles {{ display:flex; align-items:center; gap:5px; flex-shrink:0; }}
    .mini-tgl {{ display:inline-flex; align-items:center; gap:3px; padding:2px 6px; border-radius:999px; border:1px solid #2f3548; background:#141925; font-size:9.8px; color:var(--sub); cursor:pointer; white-space:nowrap; flex:0 0 auto !important; }}
    .mini-tgl.on-mine {{ border-color:#4b57b5; background:rgba(104,116,238,.18); color:#c7ceff; }}
    .mini-tgl.on-cat {{ border-color:#1e7a5a; background:rgba(89,218,186,.16); color:#7ef0d2; }}
    .mini-tgl input {{ margin:0; width:11px; height:11px; }}
    .item label {{
      display:flex; align-items:center; gap:7px; flex:1; min-width:0; cursor:pointer;
    }}
    .item input {{ accent-color:var(--brand); width:14px; height:14px; flex-shrink:0; }}
    .item .cname {{
      flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
    }}
    .item.excluded .cname {{
      color:var(--muted); text-decoration:line-through; opacity:.75;
    }}
    .item-tag {{
      font-size:9.8px; font-weight:700; padding:1px 6px; border-radius:999px; flex-shrink:0;
    }}
    .item-tag.on {{ background:#112922; color:var(--good); border:1px solid #205745; }}
    .item-tag.off {{ background:#2a171f; color:var(--bad); border:1px solid #612d3c; }}
    .rm-btn {{
      background:transparent; color:var(--muted); padding:1px 5px; border-radius:6px;
      font-size:14px; line-height:1; flex-shrink:0;
    }}
    .rm-btn:hover {{ background:#2a171f; color:var(--bad); }}
    .inline-add-row {{ display:flex; gap:6px; margin-bottom:8px; }}
    .inline-add-row input {{
      flex:1; min-width:0; padding:6px 8px; border-radius:8px; border:1px solid var(--edge);
      background:var(--bg); color:var(--text); font-size:11.4px;
    }}
    .tiny-note {{ font-size:10.3px; color:var(--muted); margin-top:6px; line-height:1.4; }}

    .prog-wrap {{
      display:none; background:#191f38; border:1px solid #3c477d;
      border-radius:11px; padding:9px 11px; margin-bottom:9px;
    }}
    .prog-top {{ display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; font-size:11.2px; color:#d0d7ff; }}
    .bar-bg {{ height:6px; border-radius:99px; background:#0d0f16; overflow:hidden; }}
    .bar-fill {{ height:100%; width:0%; background:linear-gradient(90deg,#5d69e6,#59daba); transition:width .25s; }}

    .status {{
      font-size:11.4px; padding:9px 11px; border-radius:10px;
      background:var(--surface); border:1px solid var(--edge);
      color:var(--sub); white-space:pre-line; line-height:1.55; margin-bottom:8px;
    }}
    .status.ok {{ background:#10251e; border-color:#1f5241; color:#7de6c3; }}
    .status.err {{ background:#28161e; border-color:#5e2b3a; color:#ff98a1; }}

    .footer-row {{
      display:flex; align-items:center; justify-content:space-between;
      padding:6px 2px; font-size:11.2px; color:var(--sub);
    }}
    .switch {{ display:inline-flex; align-items:center; gap:6px; cursor:pointer; }}
    .switch input {{ accent-color:var(--good); }}

    details {{ margin-top:6px; background:var(--surface); border:1px solid var(--edge); border-radius:10px; padding:8px 10px; }}
    summary {{ cursor:pointer; font-size:11.2px; font-weight:600; color:var(--sub); }}
    label.fld {{ display:block; font-size:10.8px; color:var(--sub); margin:8px 0 3px; }}
    input[type="url"], input[type="password"], textarea {{
      width:100%; padding:6px 8px; border-radius:8px; border:1px solid var(--edge);
      background:var(--bg); color:var(--text); font-size:11.5px; direction:ltr; text-align:left;
    }}
  </style>
</head>
<body>
  <div class="topbar">
    <div class="brand">
      <div class="logo">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M5 18L9.5 6H12.5L8 18H5Z" fill="#6874ee"/>
          <path d="M11 18L15.5 6H18.5L14 18H11Z" fill="#a4afff"/>
          <circle cx="18.2" cy="16.2" r="2.2" fill="#59daba"/>
        </svg>
      </div>
      <div>
        <h1>مسار — المزامنة v4.5.3</h1>
        <small>Teams Multi-Channel · PDF · WhatsApp</small>
      </div>
    </div>
    <div class="top-actions">
      <button id="openSidePanelBtn" type="button" class="side-btn" title="فتح في الشريط الجانبي الدائم للمتصفح">شريط جانبي</button>
      <span id="connPill" class="conn-pill"><i class="dot"></i><span>فحص</span></span>
    </div>
  </div>

  <!-- LIVE PROGRESS BAR (PERSISTS ACROSS POPUP CLOSE) -->
  <div id="progWrap" class="prog-wrap">
    <div class="prog-top">
      <span id="progText">جاري المسح في الخلفية...</span>
      <button id="stopBtn" type="button" class="btn-danger" style="padding:3px 9px; font-size:10.5px;">إيقاف</button>
    </div>
    <div class="bar-bg"><div id="progBar" class="bar-fill"></div></div>
  </div>

  <!-- STATUS OUTPUT -->
  <div id="status" class="status">جاهز للمزامنة مع مسار.</div>

  <!-- QUICK SMART ALL-IN-ONE SYNC + LIVE PDF QUEUE MONITOR -->
  <section class="step-card" style="border-color:#3c477d;background:linear-gradient(135deg,#191e36,#151822);">
    <div class="step-head">
      <div class="step-title"><span class="num" style="background:#5d69e6;color:#fff;">★</span>مزامنة ذكية شاملة (في الخلفية)</div>
      <span id="pdfBadge" class="pill good">0 PDF</span>
    </div>
    <p class="desc">يعمل في الخلفية حتى لو أغلقت النافذة — يمسح General + القنوات الفرعية (Lectures/Labs/Sections) ويحمل الـ PDF.</p>
    <div class="btn-row single">
      <button id="smartAllBtn" class="btn-primary">مزامنة ذكية شاملة (المواعيد + القنوات الفرعية + PDF)</button>
    </div>
    <div id="pdfQueueBar" class="queue-bar">
      <span id="pdfQueueText">طابور PDF: تم <strong>0</strong> · جاري <strong>0</strong> · فشل <strong>0</strong></span>
      <button id="retryFailedPdfsBtn" type="button" class="btn-danger" style="display:none;padding:3px 8px;font-size:10.5px;">إعادة الفاشل</button>
    </div>
    <div id="reviewPreviewBar" style="display:none;margin-top:7px;padding:6px 9px;border-radius:8px;background:#2b2114;border:1px solid #6b4e1e;color:#ffd082;font-size:11px;"></div>
  </section>

  <!-- WHATSAPP WEB ONE-CLICK GROUP MIRROR SYNC -->
  <section class="step-card" style="border-color:#205745;background:linear-gradient(135deg,#10261f,#151822);">
    <div class="step-head">
      <div class="step-title"><span class="num" style="background:#197a5a;color:#fff;">WA</span>مزامنة جروب واتساب الحالي</div>
      <span class="pill good">Mirror + Sync</span>
    </div>
    <p class="desc">يمسح رسائل الجروب المفتوح على WhatsApp Web كما هي (المرسل، الألوان، التوقيت، الردود، المرفقات) ويعكسها فوراً في شاشة واتساب داخل مسار.</p>
    <label class="switch" style="margin:2px 0 8px;font-size:10.8px;color:var(--sub);">
      <input id="waScrollUpToggle" type="checkbox" />
      <span>سحب الرسائل الأقدم تدريجياً لالتقاط الرسائل الفائتة (Scroll Up)</span>
    </label>
    <div class="btn-row single">
      <button id="syncWaGroupBtn" class="btn-good" aria-label="Sync Current Group to Masar">مزامنة الجروب الحالي إلى مسار</button>
    </div>
    <div id="waSyncStatus" class="tiny-note" style="display:none;color:var(--good);margin-top:7px;"></div>
  </section>

  <!-- STEP 1: Interactive Course Manager -->
  <section class="step-card">
    <div class="step-head">
      <div class="step-title"><span class="num">1</span>إدارة مواد السحب</div>
      <span id="courseBadge" class="pill">0 مفعّلة</span>
    </div>
    <p class="desc">تقدر تحدد كل مادة بشكل مستقل: <strong>عندي</strong> (لمخططك الشخصي) و/أو <strong>للكتالوج</strong> (تتجمع في الداتابيز لأصحابك حتى لو مش عاوزها عندك).</p>
    <div class="btn-row">
      <button id="manageCoursesBtn" class="btn-outline">تعديل / استبعاد المواد</button>
      <button id="scanCoursesBtn" class="btn-soft">اكتشاف من Teams</button>
    </div>
    <div id="confirmPanel" class="checklist-box">
      <div class="step-head" style="margin-bottom:4px;">
        <span id="courseCountHint" style="font-size:10.8px; color:var(--accent);">عندي: 0 · للكتالوج: 0</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button id="selectAllBtn" type="button" class="btn-link">الكل عندي</button>
          <button id="selectNoneBtn" type="button" class="btn-link">لا شيء عندي</button>
          <button id="selectAllCatalogBtn" type="button" class="btn-link" style="color:var(--good);">الكل للكتالوج</button>
          <button id="selectNoneCatalogBtn" type="button" class="btn-link" style="color:var(--sub);">إخلاء الكتالوج</button>
        </div>
      </div>
      <div id="courseList" class="list"></div>
      <div class="inline-add-row">
        <input id="manualCourseInput" type="text" dir="auto" placeholder="إضافة اسم مادة يدوياً..." />
        <button id="addCourseBtn" type="button" class="btn-outline" style="padding:6px 10px;">+ إضافة</button>
      </div>
      <div class="btn-row single">
        <button id="saveCoursesBtn" class="btn-good">حفظ ومزامنة القائمة ✓</button>
      </div>
      <div class="tiny-note">أي تعديل يُحفظ فوراً تلقائياً — المواد المستبعدة لن يُسحب منها أي منشورات أو ملفات.</div>
    </div>
  </section>

  <details>
    <summary>سحب يدوي (المواعيد فقط أو الملفات فقط)</summary>
  <!-- STEP 2: Sync Deadlines & Posts (Multi-Channel) -->
  <section class="step-card">
    <div class="step-head">
      <div class="step-title"><span class="num">2</span>سحب المواعيد والمنشورات</div>
      <span class="pill">General + القنوات الفرعية</span>
    </div>
    <p class="desc">يمر على منشورات الدكاترة والمعيدين في General وقنوات Lectures/Labs/Sections ويسحب المواعيد والدرجات.</p>
    <div class="btn-row">
      <button id="sweepPostsBtn" class="btn-primary">سحب مواعيد كل موادي</button>
      <button id="scanOpenPostsBtn" class="btn-outline" title="سحب منشورات القناة المفتوحة حالياً فقط">الحالية فقط</button>
    </div>
  </section>

  <!-- STEP 3: Sync Shared Files -->
  <section class="step-card">
    <div class="step-head">
      <div class="step-title"><span class="num">3</span>سحب المحاضرات واللابات (Shared)</div>
      <span class="pill">كل المجلدات + PDF</span>
    </div>
    <p class="desc">يدخل تبويب Shared ويسحب كل مجلدات المحاضرات واللابات والشيتات والسكاشن وملفات الـ PDF.</p>
    <div class="btn-row">
      <button id="sweepSharedBtn" class="btn-soft">سحب ملفات كل موادي</button>
      <button id="scanOpenSharedBtn" class="btn-outline" title="سحب ملفات Shared للقناة المفتوحة حالياً فقط">الحالية فقط</button>
    </div>
  </section>

  </details>

  <!-- STEP 4: Diff Preview + Chunked Publish to Central Admin Course Catalog -->
  <section class="step-card" style="border-color:#205745;background:linear-gradient(135deg,#11241e,#151822);">
    <div class="step-head">
      <div class="step-title"><span class="num" style="background:#197a5a;color:#fff;">4</span>نشر ذكي في كتالوج مسار (للطلاب)</div>
      <span class="pill good">Diff + مجزّأ</span>
    </div>
    <p class="desc">يقارن مع الكتالوج الحالي ويرفع المحاضرات والـ PDF الجديدة فقط على دفعات آمنة (مادة بمادة).</p>
    <label class="switch" style="margin:2px 0 8px;font-size:10.8px;">
      <input id="catalogDraftOnly" type="checkbox" />
      <span>حفظ في الداتابيز فقط (مسودة — تختار لاحقاً من التطبيق إيه يتنشر لأصحابك)</span>
    </label>
    <div class="btn-row tri">
      <button id="previewDiffCatalogBtn" class="btn-soft" title="فحص المواد وعرض الجديد فقط قبل الرفع">معاينة الجديد</button>
      <button id="publishAllCatalogBtn" class="btn-good">نشر كل الجديد</button>
      <button id="publishOpenCatalogBtn" class="btn-outline" title="نشر ملفات المادة المفتوحة حالياً فقط">الحالية</button>
    </div>
    <div id="diffPreviewBox" class="diff-box">
      <div id="diffPreviewTitle" style="font-weight:700;color:var(--good);"></div>
      <div id="diffPreviewLines" class="diff-lines"></div>
      <button id="confirmDiffPublishBtn" type="button" class="btn-good" style="width:100%;">تأكيد نشر الجديد فقط في الكتالوج ✓</button>
    </div>
  </section>

  <div class="footer-row">
    <label class="switch"><input id="autoSync" type="checkbox" checked /> سحب تلقائي في الخلفية عند تصفح Teams وواتساب</label>
  </div>

  <details>
    <summary>سجل السحب الأخير (آخر 30 عملية)</summary>
    <div id="syncLogBox" style="max-height:130px;overflow-y:auto;margin-top:6px;font-size:10.5px;color:var(--sub);line-height:1.5;">لا توجد عمليات مسجلة بعد.</div>
  </details>
  <details>
    <summary>أدوات: فحص المشاكل ونسخ الإعدادات</summary>
    <div class="btn-row single"><button id="diagBtn" type="button" class="btn-soft">افحص التبويب المفتوح وانسخ التقرير</button></div>
    <div class="btn-row">
      <button id="exportCfgBtn" type="button" class="btn-outline">نسخ الإعدادات</button>
      <button id="importCfgBtn" type="button" class="btn-outline">استرجاع من المربع</button>
    </div>
    <textarea id="toolsBox" rows="6" dir="auto" placeholder="التقرير أو نسخة الإعدادات تظهر هنا. للاسترجاع: الصق النسخة ثم اضغط «استرجاع من المربع»."></textarea>
  </details>
  <details>
    <summary>الإعدادات المتقدمة (رابط الكتالوج · الأدمن · واتساب)</summary>
    <label class="fld" for="appUrl">رابط مسار المحلي</label>
    <input id="appUrl" type="url" value="{clean_url}" />
    <label class="fld" for="catalogUrl">رابط كتالوج مسار (محلي أو أونلاين للنشر للطلاب)</label>
    <input id="catalogUrl" type="url" placeholder="http://127.0.0.1:47821 أو https://your-masar-app.run.app" />
    <label class="fld" for="adminPasscode">كلمة مرور الأدمن (لنشر الكتالوج وزر + كتالوج في واتساب)</label>
    <input id="adminPasscode" type="password" placeholder="أدخل كلمة مرور الأدمن التي عيّنتها في التطبيق" />
    <label class="fld" for="syncToken">رمز المزامنة (Sync Token)</label>
    <input id="syncToken" type="password" placeholder="msr_..." />
    <label class="fld" for="waGroups">جروبات واتساب المسموح بمراقبتها (سطر لكل جروب)</label>
    <textarea id="waGroups" rows="2" placeholder="جروب الدفعة&#10;CS101"></textarea>
    <button id="saveCfgBtn" class="btn-soft" style="width:100%; margin-top:8px;">حفظ الإعدادات وطلب صلاحية الرابط</button>
  </details>
  <script src="teams-scanners.js"></script>
  <script src="popup.js"></script>
</body>
</html>"""

    popup_js = r"""// Masar Auto-Sync Popup & Side Panel Controller v4.1
const $ = (id) => document.getElementById(id);
const connPill = $('connPill');
const openSidePanelBtn = $('openSidePanelBtn');
const courseBadge = $('courseBadge');
const manageCoursesBtn = $('manageCoursesBtn');
const scanCoursesBtn = $('scanCoursesBtn');
const confirmPanel = $('confirmPanel');
const courseCountHint = $('courseCountHint');
const courseList = $('courseList');
const selectAllBtn = $('selectAllBtn');
const selectNoneBtn = $('selectNoneBtn');
const selectAllCatalogBtn = $('selectAllCatalogBtn');
const selectNoneCatalogBtn = $('selectNoneCatalogBtn');
const catalogDraftOnlyEl = $('catalogDraftOnly');
const manualCourseInput = $('manualCourseInput');
const addCourseBtn = $('addCourseBtn');
const saveCoursesBtn = $('saveCoursesBtn');
const smartAllBtn = $('smartAllBtn');
const syncWaGroupBtn = $('syncWaGroupBtn');
const waScrollUpToggle = $('waScrollUpToggle');
const waSyncStatus = $('waSyncStatus');
const pdfBadge = $('pdfBadge');
const pdfQueueText = $('pdfQueueText');
const retryFailedPdfsBtn = $('retryFailedPdfsBtn');
const reviewPreviewBar = $('reviewPreviewBar');
const syncLogBox = $('syncLogBox');
const sweepPostsBtn = $('sweepPostsBtn');
const scanOpenPostsBtn = $('scanOpenPostsBtn');
const sweepSharedBtn = $('sweepSharedBtn');
const scanOpenSharedBtn = $('scanOpenSharedBtn');
const previewDiffCatalogBtn = $('previewDiffCatalogBtn');
const publishAllCatalogBtn = $('publishAllCatalogBtn');
const publishOpenCatalogBtn = $('publishOpenCatalogBtn');
const diffPreviewBox = $('diffPreviewBox');
const diffPreviewTitle = $('diffPreviewTitle');
const diffPreviewLines = $('diffPreviewLines');
const confirmDiffPublishBtn = $('confirmDiffPublishBtn');
const progWrap = $('progWrap');
const progText = $('progText');
const progBar = $('progBar');
const stopBtn = $('stopBtn');
const statusEl = $('status');
const autoSyncEl = $('autoSync');
const appUrlEl = $('appUrl');
const catalogUrlEl = $('catalogUrl');
const adminPasscodeEl = $('adminPasscode');
const tokenEl = $('syncToken');
const waGroupsEl = $('waGroups');
const saveCfgBtn = $('saveCfgBtn');

let knownCourses = [];
let excludedSet = new Set();
let catalogSet = new Set();
let hasSavedCatalogList = false;
let statusPollTimer = null;
const normCourse = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

function setStatus(text, kind = '') {
  if (!text) return;
  statusEl.textContent = text;
  statusEl.className = 'status' + (kind ? ' ' + kind : '');
}

function setProgress(show, pct = 0, label = '') {
  progWrap.style.display = show ? 'block' : 'none';
  if (show) {
    progBar.style.width = Math.max(4, Math.min(100, pct)) + '%';
    progText.textContent = label || 'جاري المسح في الخلفية...';
  }
}

function setBusy(busy) {
  [
    smartAllBtn, syncWaGroupBtn, manageCoursesBtn, scanCoursesBtn, addCourseBtn, saveCoursesBtn,
    sweepPostsBtn, scanOpenPostsBtn, sweepSharedBtn, scanOpenSharedBtn,
    previewDiffCatalogBtn, publishAllCatalogBtn, publishOpenCatalogBtn, confirmDiffPublishBtn,
  ].forEach((b) => {
    if (b) b.disabled = busy;
  });
}

function renderPdfQueueStats(stats) {
  if (!stats || !pdfQueueText) return;
  const dl = Number(stats.downloaded || 0);
  const pend = Number(stats.pending || 0);
  const fail = Number(stats.failed || 0);
  pdfQueueText.innerHTML =
    'طابور PDF: تم <strong>' + dl + '</strong> · جاري <strong>' + pend + '</strong> · ' +
    (fail > 0 ? '<span class="fail-txt">فشل ' + fail + '</span>' : 'فشل <strong>0</strong>');
  if (retryFailedPdfsBtn) {
    retryFailedPdfsBtn.style.display = fail > 0 ? 'inline-flex' : 'none';
    if (fail > 0 && Array.isArray(stats.failedNames) && stats.failedNames.length) {
      retryFailedPdfsBtn.title = 'فشل تحميل: ' + stats.failedNames.join('، ');
    }
  }
}

function renderSyncLog(list) {
  if (!syncLogBox || !Array.isArray(list) || !list.length) return;
  syncLogBox.innerHTML = list.slice(0, 30).map((ev) => {
    const t = ev.ts ? new Date(ev.ts).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '';
    const row = document.createElement('div');
    row.textContent = '[' + t + '] ' + (ev.title || '') + (ev.detail ? ' — ' + ev.detail : '');
    return row.outerHTML;
  }).join('');
}

function applyJobState(job) {
  if (!job) return;
  setBusy(Boolean(job.running));
  if (job.running) {
    setProgress(true, job.pct || 5, job.label || 'جاري التنفيذ في الخلفية...');
    startStatusPolling();
  } else {
    setProgress(false);
    stopStatusPolling();
  }
  if (job.statusText) {
    setStatus(job.statusText, job.statusKind || '');
  }
  if (diffPreviewBox) {
    const dp = job.diffPreview;
    if (dp && Array.isArray(dp.lines) && dp.lines.length) {
      diffPreviewBox.style.display = 'block';
      diffPreviewTitle.textContent =
        'الجديد للنشر: ' + dp.totalNewFiles + ' ملف (' + dp.totalNewPdfs + ' PDF) · موجود مسبقاً: ' + dp.totalAlreadySynced;
      diffPreviewLines.textContent = dp.lines.join('\n');
      if (confirmDiffPublishBtn) {
        confirmDiffPublishBtn.disabled = Boolean(job.running) || (dp.totalNewFiles === 0 && dp.totalNewCourses === 0);
      }
    } else {
      diffPreviewBox.style.display = 'none';
    }
  }
}

function startStatusPolling() {
  if (statusPollTimer) return;
  statusPollTimer = setInterval(() => {
    chrome.runtime.sendMessage({ type: 'MASAR_GET_STATUS' }, (resp) => {
      if (chrome.runtime.lastError || !resp) return;
      if (resp.pdfQueueStats) renderPdfQueueStats(resp.pdfQueueStats);
      if (resp.syncLog) renderSyncLog(resp.syncLog);
      if (resp.activeJob) applyJobState(resp.activeJob);
    });
  }, 1400);
}

function stopStatusPolling() {
  if (statusPollTimer) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'MASAR_JOB_PROGRESS') {
    if (msg.pdfQueueStats) renderPdfQueueStats(msg.pdfQueueStats);
    if (msg.state) applyJobState(msg.state);
  }
});

// Side Panel opener (so user can keep Masar pinned open permanently)
if (openSidePanelBtn) {
  openSidePanelBtn.addEventListener('click', async () => {
    try {
      if (chrome.sidePanel && chrome.sidePanel.open) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.windowId != null) {
          await chrome.sidePanel.open({ windowId: tab.windowId });
          window.close();
          return;
        }
      }
      setStatus('الشريط الجانبي غير مدعوم في هذا الإصدار — العمليات مستمرة في الخلفية حتى لو أغلقت النافذة ✓', 'ok');
    } catch {
      setStatus('العمليات مستمرة في الخلفية تلقائياً حتى لو أغلقت النافذة ✓', 'ok');
    }
  });
}

// Runtime optional HTTPS host permission helper for online Catalog URLs
async function ensureCatalogOriginPermission(rawCatalogUrl) {
  const target = String(rawCatalogUrl || '').trim();
  if (!target) return true;
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== 'https:') return true;
    if (!chrome.permissions || !chrome.permissions.request) return true;
    const originPattern = parsed.origin + '/*';
    const hasAlready = await chrome.permissions.contains({ origins: [originPattern] });
    if (hasAlready) return true;
    const granted = await chrome.permissions.request({ origins: [originPattern] });
    return Boolean(granted);
  } catch {
    return false;
  }
}

function mergeKnownCourses(list) {
  const seen = new Set(knownCourses.map(normCourse));
  for (const raw of (list || [])) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    const key = normCourse(clean);
    if (clean && !seen.has(key)) {
      seen.add(key);
      knownCourses.push(clean);
    }
  }
}

function getSplitCourses() {
  const confirmed = [];
  const excluded = [];
  const catalogCourses = [];
  for (const c of knownCourses) {
    const key = normCourse(c);
    if (excludedSet.has(key)) excluded.push(c);
    else confirmed.push(c);
    if (catalogSet.has(key)) catalogCourses.push(c);
  }
  return { confirmed, excluded, catalogCourses };
}

function updateCourseBadge() {
  const { confirmed, catalogCourses } = getSplitCourses();
  const cLen = confirmed.length;
  const catLen = catalogCourses.length;
  if (!knownCourses.length) {
    courseBadge.textContent = 'لم تُحدد بعد';
    courseBadge.className = 'pill';
  } else {
    courseBadge.textContent = 'عندي ' + cLen + ' · كتالوج ' + catLen;
    courseBadge.className = 'pill' + (cLen || catLen ? ' good' : '');
  }
  courseCountHint.textContent = 'عندي: ' + cLen + ' · للكتالوج: ' + catLen;
}

function persistCourseSelection() {
  const { confirmed, excluded, catalogCourses } = getSplitCourses();
  hasSavedCatalogList = true;
  updateCourseBadge();
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { confirmedCourses: confirmed, excludedCourses: excluded, catalogCourses },
      () => resolve({ confirmed, excluded, catalogCourses })
    );
  });
}

function renderDiscoveredCourses() {
  courseList.innerHTML = '';
  if (!knownCourses.length) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:10px 4px; text-align:center; font-size:11.2px; color:var(--muted);';
    empty.textContent = 'لا توجد مواد بعد — اضغط «اكتشاف من Teams» أو أضف مادة يدوياً بالأسفل.';
    courseList.appendChild(empty);
    updateCourseBadge();
    return;
  }
  for (const c of knownCourses) {
    const key = normCourse(c);
    const isMine = !excludedSet.has(key);
    const isCat = catalogSet.has(key);
    const row = document.createElement('div');
    row.className = 'item' + (!isMine && !isCat ? ' excluded' : '');

    const span = document.createElement('span');
    span.className = 'cname';
    span.style.flex = '1';
    span.style.minWidth = '0';
    span.textContent = c;
    span.title = c;

    const toggles = document.createElement('div');
    toggles.className = 'item-toggles';

    const mineLbl = document.createElement('label');
    mineLbl.className = 'mini-tgl' + (isMine ? ' on-mine' : '');
    mineLbl.title = 'تظهر في مخططك الشخصي';
    const mineCb = document.createElement('input');
    mineCb.type = 'checkbox';
    mineCb.checked = isMine;
    const mineTxt = document.createElement('span');
    mineTxt.textContent = 'عندي';
    mineLbl.appendChild(mineCb);
    mineLbl.appendChild(mineTxt);

    const catLbl = document.createElement('label');
    catLbl.className = 'mini-tgl' + (isCat ? ' on-cat' : '');
    catLbl.title = 'تُرفع إلى كتالوج الداتابيز لأصحابك (حتى لو مش عندك)';
    const catCb = document.createElement('input');
    catCb.type = 'checkbox';
    catCb.checked = isCat;
    const catTxt = document.createElement('span');
    catTxt.textContent = 'للكتالوج';
    catLbl.appendChild(catCb);
    catLbl.appendChild(catTxt);

    const refreshRow = () => {
      const mOn = !excludedSet.has(key);
      const cOn = catalogSet.has(key);
      row.className = 'item' + (!mOn && !cOn ? ' excluded' : '');
      mineLbl.className = 'mini-tgl' + (mOn ? ' on-mine' : '');
      catLbl.className = 'mini-tgl' + (cOn ? ' on-cat' : '');
    };

    mineCb.addEventListener('change', async () => {
      if (mineCb.checked) excludedSet.delete(key);
      else excludedSet.add(key);
      refreshRow();
      const { confirmed, catalogCourses } = await persistCourseSelection();
      setStatus('تم حفظ اختيارك ✓ (عندي: ' + confirmed.length + ' · للكتالوج: ' + catalogCourses.length + ')', 'ok');
    });

    catCb.addEventListener('change', async () => {
      if (catCb.checked) catalogSet.add(key);
      else catalogSet.delete(key);
      refreshRow();
      const { confirmed, catalogCourses } = await persistCourseSelection();
      setStatus('تم حفظ اختيار الكتالوج ✓ (عندي: ' + confirmed.length + ' · للكتالوج: ' + catalogCourses.length + ')', 'ok');
    });

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'rm-btn';
    rm.textContent = '×';
    rm.title = 'حذف المادة من القائمة نهائياً';
    rm.addEventListener('click', async () => {
      knownCourses = knownCourses.filter((x) => normCourse(x) !== key);
      excludedSet.delete(key);
      catalogSet.delete(key);
      renderDiscoveredCourses();
      await persistCourseSelection();
      setStatus('تم حذف «' + c + '» من قائمة الإضافة ✓', 'ok');
    });

    toggles.appendChild(mineLbl);
    toggles.appendChild(catLbl);
    toggles.appendChild(rm);
    row.appendChild(span);
    row.appendChild(toggles);
    courseList.appendChild(row);
  }
  updateCourseBadge();
}

function addManualCourse() {
  const val = String(manualCourseInput.value || '').replace(/\s+/g, ' ').trim();
  if (!val) return;
  const key = normCourse(val);
  mergeKnownCourses([val]);
  excludedSet.delete(key);
  catalogSet.add(key);
  manualCourseInput.value = '';
  renderDiscoveredCourses();
  void persistCourseSelection();
  setStatus('تمت إضافة «' + val + '» وتفعيلها للسحب ✓', 'ok');
}

manageCoursesBtn.addEventListener('click', () => {
  const openNow = confirmPanel.style.display === 'block';
  confirmPanel.style.display = openNow ? 'none' : 'block';
  if (!openNow) renderDiscoveredCourses();
});
addCourseBtn.addEventListener('click', addManualCourse);
manualCourseInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addManualCourse(); }
});
selectAllBtn.addEventListener('click', async () => {
  excludedSet.clear();
  renderDiscoveredCourses();
  await persistCourseSelection();
  setStatus('تم تفعيل كل المواد (' + knownCourses.length + ') للسحب ✓', 'ok');
});
selectNoneBtn.addEventListener('click', async () => {
  excludedSet = new Set(knownCourses.map(normCourse));
  renderDiscoveredCourses();
  await persistCourseSelection();
  setStatus('تم استبعاد كل المواد من «عندي» (تبقى قائمة الكتالوج كما هي).', '');
});
if (selectAllCatalogBtn) {
  selectAllCatalogBtn.addEventListener('click', async () => {
    catalogSet = new Set(knownCourses.map(normCourse));
    renderDiscoveredCourses();
    await persistCourseSelection();
    setStatus('تم تفعيل كل المواد (' + knownCourses.length + ') للكتالوج ✓', 'ok');
  });
}
if (selectNoneCatalogBtn) {
  selectNoneCatalogBtn.addEventListener('click', async () => {
    catalogSet.clear();
    renderDiscoveredCourses();
    await persistCourseSelection();
    setStatus('تم إخلاء قائمة الكتالوج (تبقى قائمة «عندي» كما هي).', '');
  });
}
if (catalogDraftOnlyEl) {
  catalogDraftOnlyEl.addEventListener('change', () => {
    chrome.storage.local.set({ catalogPublishMode: catalogDraftOnlyEl.checked ? 'draft' : 'published' });
  });
}
stopBtn.addEventListener('click', () => {
  progText.textContent = 'جاري الإيقاف...';
  chrome.runtime.sendMessage({ type: 'MASAR_STOP_JOB' });
});

if (retryFailedPdfsBtn) {
  retryFailedPdfsBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'MASAR_RETRY_FAILED_PDFS' }, (resp) => {
      if (resp && resp.pdfQueueStats) renderPdfQueueStats(resp.pdfQueueStats);
      setStatus('تمت إعادة جدولة ' + (resp?.retried || 0) + ' ملف PDF للتحميل في الخلفية ✓', 'ok');
    });
  });
}

// Initial hydrate from Service Worker
chrome.runtime.sendMessage({ type: 'MASAR_GET_CONFIG' }, (cfg) => {
  if (!cfg) return;
  if (cfg.appUrl) appUrlEl.value = cfg.appUrl;
  if (catalogUrlEl && cfg.catalogUrl) catalogUrlEl.value = cfg.catalogUrl;
  if (adminPasscodeEl && cfg.adminPasscode) adminPasscodeEl.value = cfg.adminPasscode;
  if (cfg.syncToken) tokenEl.value = cfg.syncToken;
  if (cfg.waGroups) waGroupsEl.value = cfg.waGroups;
  else if (Array.isArray(cfg.remoteWaGroups) && cfg.remoteWaGroups.length) waGroupsEl.value = cfg.remoteWaGroups.join('\n');
  autoSyncEl.checked = cfg.autoSync !== false;

  knownCourses = [];
  if (catalogDraftOnlyEl) {
    catalogDraftOnlyEl.checked = cfg.catalogPublishMode === 'draft';
  }
  const storedConfirmed = Array.isArray(cfg.confirmedCourses) ? cfg.confirmedCourses : [];
  const storedExcluded = Array.isArray(cfg.excludedCourses) ? cfg.excludedCourses : [];
  const hasStoredCatalog = Array.isArray(cfg.catalogCourses);
  hasSavedCatalogList = hasStoredCatalog;
  excludedSet = new Set(storedExcluded.map(normCourse).filter(Boolean));
  catalogSet = new Set((hasStoredCatalog ? cfg.catalogCourses : storedConfirmed).map(normCourse).filter(Boolean));
  mergeKnownCourses(storedConfirmed);
  mergeKnownCourses(storedExcluded);
  if (hasStoredCatalog) mergeKnownCourses(cfg.catalogCourses);
  if (!knownCourses.length && Array.isArray(cfg.desktopCourses) && cfg.desktopCourses.length) {
    mergeKnownCourses(cfg.desktopCourses);
  }
  renderDiscoveredCourses();
  if (!storedConfirmed.length && knownCourses.length > 0) {
    confirmPanel.style.display = 'block';
  }
  if (cfg.pdfQueueStats) renderPdfQueueStats(cfg.pdfQueueStats);
  if (cfg.syncLog) renderSyncLog(cfg.syncLog);

  if (cfg.desktopOnline) {
    connPill.className = 'conn-pill ok';
    connPill.innerHTML = '<i class="dot"></i><span>متصل ✓</span>';
    if (pdfBadge) pdfBadge.textContent = (cfg.pdfCount || 0) + ' PDF';
    if (reviewPreviewBar && Number(cfg.reviewPendingCount || 0) > 0) {
      reviewPreviewBar.style.display = 'block';
      reviewPreviewBar.textContent = 'صندوق المراجعة: ' + cfg.reviewPendingCount + ' عنصر بانتظار اعتمادك في مسار.';
    }
    const { confirmed, excluded } = getSplitCourses();
    if (!cfg.activeJob || !cfg.activeJob.statusText) {
      setStatus(
        confirmed.length
          ? ('متصل بمسار v4.1 ✓\n• مواد مفعّلة: ' + confirmed.length + (excluded.length ? ' · مستبعدة: ' + excluded.length : '') + ' · مكتبة PDF: ' + (cfg.pdfCount || 0))
          : 'متصل بمسار ✓\nابدأ بالخطوة 1 لتحديد موادك من Teams.',
        'ok'
      );
    }
  } else {
    connPill.className = 'conn-pill err';
    connPill.innerHTML = '<i class="dot"></i><span>غير متصل</span>';
    if (!cfg.activeJob || !cfg.activeJob.running) {
      setStatus('مسار المحلي غير مفتوح حالياً (يمكنك مع ذلك النشر للكتالوج الأونلاين من الخطوة 4).', 'err');
    }
  }

  if (cfg.activeJob) {
    applyJobState(cfg.activeJob);
  }
});

autoSyncEl.addEventListener('change', () => chrome.storage.local.set({ autoSync: autoSyncEl.checked }));

saveCfgBtn.addEventListener('click', async () => {
  const candidateUrl = appUrlEl.value.trim().replace(/\/+$/, '');
  const candidateCatalogUrl = catalogUrlEl ? catalogUrlEl.value.trim().replace(/\/+$/, '') : '';
  if (candidateUrl) {
    try {
      const pu = new URL(candidateUrl);
      if (pu.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(pu.hostname) || !['47821', '3000'].includes(pu.port)) {
        setStatus('رابط الخادم المحلي يجب أن يكون على منفذ 47821 أو 3000.', 'err');
        return;
      }
    } catch {
      setStatus('رابط الخادم غير صالح.', 'err');
      return;
    }
  }
  if (candidateCatalogUrl) {
    try {
      const cu = new URL(candidateCatalogUrl);
      const isLocal = cu.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(cu.hostname) && ['47821', '3000'].includes(cu.port);
      if (cu.protocol !== 'https:' && !isLocal) {
        setStatus('رابط الكتالوج يجب أن يبدأ بـ https:// أو http://localhost:3000', 'err');
        return;
      }
      if (cu.protocol === 'https:') {
        const granted = await ensureCatalogOriginPermission(candidateCatalogUrl);
        if (!granted) {
          setStatus('تم رفض صلاحية الوصول لرابط الكتالوج — وافق على الصلاحية لتمكين النشر الأونلاين.', 'err');
          return;
        }
      }
    } catch {
      setStatus('رابط الكتالوج غير صالح.', 'err');
      return;
    }
  }
  chrome.storage.local.set({
    appUrl: candidateUrl || 'http://127.0.0.1:47821',
    catalogUrl: candidateCatalogUrl,
    adminPasscode: adminPasscodeEl ? adminPasscodeEl.value.trim() : '',
    syncToken: tokenEl.value.trim(),
    waGroups: waGroupsEl.value.trim(),
    autoSync: autoSyncEl.checked,
  }, () => setStatus('تم حفظ الإعدادات المتقدمة وتفعيل صلاحية الكتالوج ✓', 'ok'));
});

function sendMsgPromise(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (r) => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
      else resolve(r || { ok: false, error: 'لم يرد خادم الإضافة.' });
    });
  });
}

async function getActiveTeamsTab(allowWhatsApp = false) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !tab.url) return { err: 'لم يتم العثور على تبويب نشط.' };
  try {
    const parsed = new URL(tab.url);
    const h = parsed.hostname.toLowerCase();
    const isTeams = parsed.protocol === 'https:' && (
      h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')
      || h === 'teams.cloud.microsoft' || h.endsWith('.cloud.microsoft')
      || h === 'teams.live.com'
      || h === 'assignments.onenote.com'
      || h.endsWith('.sharepoint.com') || h.endsWith('.sharepoint-df.com')
    );
    const isWa = allowWhatsApp && parsed.protocol === 'https:' && h === 'web.whatsapp.com';
    if (isTeams || isWa) return { tab };
  } catch {}
  return { err: allowWhatsApp ? 'افتح Microsoft Teams أو WhatsApp Web أولاً.' : 'افتح Microsoft Teams أولاً.' };
}

async function startBackgroundJob(kind, needsCatalogPermission = false) {
  const { tab, err } = await getActiveTeamsTab(false);
  if (err) { setStatus(err, 'err'); return; }
  if (needsCatalogPermission) {
    const catUrl = catalogUrlEl ? catalogUrlEl.value.trim() : '';
    if (catUrl.startsWith('https://')) {
      const okPerm = await ensureCatalogOriginPermission(catUrl);
      if (!okPerm) {
        setStatus('يلزم السماح للإضافة بالوصول إلى رابط الكتالوج الأونلاين أولاً.', 'err');
        return;
      }
    }
  }
  const res = await sendMsgPromise({ type: 'MASAR_START_JOB', kind, tabId: tab.id });
  if (!res.ok) {
    setStatus(res.error || 'تعذر بدء العملية.', 'err');
    return;
  }
  setBusy(true);
  setProgress(true, 6, 'بدء التنفيذ في الخلفية (لن يتوقف إذا أغلقت النافذة)...');
  startStatusPolling();
}

// =========================================================
// STEP 1: DISCOVER & MANAGE COURSES
// =========================================================
scanCoursesBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { tab, err } = await getActiveTeamsTab(true);
    if (err) { setStatus(err, 'err'); return; }
    setStatus('جاري اكتشاف موادك من صفحة Teams...', '');
    const allowedGroups = waGroupsEl.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const frameResults = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: inlineFrameScanner, args: [allowedGroups] });
    const foundCourses = new Set();
    let firstNote = '';
    for (const fr of frameResults || []) {
      const r = fr && fr.result;
      if (!r) continue;
      if (r.note && !firstNote) firstNote = r.note;
      (r.courses || []).forEach((c) => foundCourses.add(c));
    }
    const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses', 'catalogCourses']);
    excludedSet = new Set([...Array.from(excludedSet), ...((st.excludedCourses || []).map(normCourse))].filter(Boolean));
    if (Array.isArray(st.catalogCourses)) {
      hasSavedCatalogList = true;
      catalogSet = new Set([...Array.from(catalogSet), ...st.catalogCourses.map(normCourse)].filter(Boolean));
    }
    mergeKnownCourses(st.confirmedCourses || []);
    mergeKnownCourses(st.excludedCourses || []);
    if (Array.isArray(st.catalogCourses)) mergeKnownCourses(st.catalogCourses);
    mergeKnownCourses(Array.from(foundCourses));
    if (!hasSavedCatalogList) {
      for (const fc of foundCourses) catalogSet.add(normCourse(fc));
    }
    if (!knownCourses.length) {
      setStatus(firstNote || 'لم يتم العثور على مواد. افتح قائمة All teams في Teams ثم أعد المحاولة.', 'err');
      return;
    }
    confirmPanel.style.display = 'block';
    renderDiscoveredCourses();
    const { confirmed, excluded } = await persistCourseSelection();
    setStatus('تم تحديث القائمة (' + knownCourses.length + ' مادة) ✓\n• مفعّلة: ' + confirmed.length + ' · مستبعدة: ' + excluded.length, 'ok');
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setBusy(false); }
});

saveCoursesBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { confirmed, excluded } = await persistCourseSelection();
    confirmPanel.style.display = 'none';
    if (!confirmed.length) {
      setStatus('تم حفظ القائمة ✓ (0 مواد مفعّلة · ' + excluded.length + ' مستبعدة).', 'ok');
      return;
    }
    const res = await sendMsgPromise({
      type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: 'Microsoft Teams',
      confirmedCoursesOnly: true, courses: confirmed, items: [], sharedFiles: [], force: true,
    });
    if (!res.ok) { setStatus('حُفظت القائمة في الإضافة لكن لم نصل لمسار المحلي:\n' + res.error, 'err'); return; }
    setStatus('تم حفظ ومزامنة القائمة بنجاح ✓\n• مفعّلة: ' + confirmed.length + ' · مستبعدة: ' + excluded.length, 'ok');
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setBusy(false); }
});

// =========================================================
// SINGLE-CHANNEL QUICK SCANS (FAST, DIRECT)
// =========================================================
scanOpenPostsBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { tab, err } = await getActiveTeamsTab(true);
    if (err) { setStatus(err, 'err'); return; }
    let isWaTab = false;
    try { isWaTab = new URL(tab.url || '').hostname.toLowerCase() === 'web.whatsapp.com'; } catch {}
    if (!isWaTab) {
      try {
        const swRes = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: ensurePostsTabSelectedOnly });
        if ((swRes || []).some((fr) => fr && fr.result && fr.result.switchedToPosts)) {
          setProgress(true, 22, 'الانتقال لتبويب Posts...');
          await new Promise((r) => setTimeout(r, 1800));
        }
      } catch {}
    }
    setProgress(true, 45, 'قراءة منشورات القناة المفتوحة...');
    const allowedGroups = waGroupsEl.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const frameResults = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: inlineFrameScanner, args: [allowedGroups] });
    const items = [], links = new Set(), textChunks = [], chatMessages = [];
    let sourceType = 'teams', sourceName = '', activeCourse = '', channelUrl = '', note = '', groupSubtitle = '', membersCount = 0;
    for (const fr of frameResults || []) {
      const r = fr && fr.result;
      if (!r) continue;
      if (r.sourceType === 'whatsapp') sourceType = 'whatsapp';
      if (r.note && !note) note = r.note;
      if (r.activeCourse && !activeCourse) activeCourse = r.activeCourse;
      if (r.sourceName && !sourceName) sourceName = r.sourceName;
      if (r.channelUrl && !channelUrl) channelUrl = r.channelUrl;
      if (r.groupSubtitle && !groupSubtitle) groupSubtitle = r.groupSubtitle;
      if (r.membersCount > membersCount) membersCount = r.membersCount;
      (r.items || []).forEach((it) => items.push(it));
      (r.chatMessages || []).forEach((cm) => chatMessages.push(cm));
      (r.links || []).forEach((l) => links.add(l));
      if (r.pageText && r.pageText.length > 30) textChunks.push(r.pageText);
    }
    const cname = activeCourse || sourceName || '';
    if (sourceType === 'teams' && cname && excludedSet.has(normCourse(cname))) {
      setStatus('المادة «' + cname + '» مستبعدة من السحب حالياً.', 'err');
      return;
    }
    const pageText = textChunks.join('\n===\n').slice(0, 12000);
    if (!items.length && pageText.length < 30) {
      setStatus(note || 'لم يتم العثور على منشورات في تبويب Posts لهذه القناة — تأكد أن القناة بها منشورات، أو استخدم الخطوة 3 لسحب ملفات Shared.', 'err');
      return;
    }
    setProgress(true, 80, 'إرسال منشورات «' + cname + '» لمسار...');
    const res = await sendMsgPromise({
      type: 'MASAR_PUSH_SYNC', sourceType, sourceName: cname, activeCourse: cname,
      channelUrl: channelUrl || tab.url || '', confirmedCoursesOnly: true,
      courses: cname && sourceType === 'teams' ? [cname] : [],
      items: items.map((it) => ({ ...it, courseGuess: cname || it.courseGuess })),
      chatMessages: chatMessages.slice(-80), groupSubtitle, membersCount,
      sharedFiles: [], pageText, pageLinks: Array.from(links), force: true,
    });
    if (!res.ok) { setStatus('فشلت المزامنة:\n' + res.error, 'err'); return; }
    const totalHandled = (res.addedCount || 0) + (res.updatedCount || 0) + (res.duplicateCount || 0) + (res.reviewQueuedCount || 0);
    if (items.length === 0 && totalHandled === 0) {
      setStatus(
        sourceType === 'whatsapp'
          ? 'لم تُرصد رسائل أكاديمية جديدة في الجروب المفتوح على WhatsApp Web.'
          : 'لم تُرصد منشورات أكاديمية في تبويب Posts لهذه القناة — تأكد إن القناة فيها منشورات، أو استخدم الخطوة 3 لسحب ملفات Shared.',
        'err'
      );
      return;
    }
    setStatus(
      'تم مسح منشورات «' + (cname || 'القناة') + '» ✓\n• الممسوح: ' + items.length +
      ' · جديد: ' + (res.addedCount || 0) +
      (res.updatedCount ? ' · محدّث: ' + res.updatedCount : '') +
      (res.duplicateCount ? ' · مكرر: ' + res.duplicateCount : '') +
      (res.reviewQueuedCount ? ' · للمراجعة: ' + res.reviewQueuedCount : ''),
      'ok'
    );
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setProgress(false); setBusy(false); }
});

scanOpenSharedBtn.addEventListener('click', () => { void startBackgroundJob('scan_shared_open', false); });

// =========================================================
// WHATSAPP WEB ONE-CLICK GROUP MIRROR SYNC
// =========================================================
if (syncWaGroupBtn) {
  syncWaGroupBtn.addEventListener('click', async () => {
    setBusy(true);
    if (waSyncStatus) {
      waSyncStatus.style.display = 'block';
      waSyncStatus.style.color = 'var(--accent)';
      waSyncStatus.textContent = 'جاري فحص رسائل الجروب المفتوح على WhatsApp Web...';
    }
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const isWaTab = Boolean(tab && tab.id && tab.url && tab.url.startsWith('https://web.whatsapp.com/'));
      if (!isWaTab) {
        const msg = 'افتح جروب واتساب على https://web.whatsapp.com/ أولاً.';
        if (waSyncStatus) { waSyncStatus.style.color = 'var(--bad)'; waSyncStatus.textContent = msg; }
        setStatus(msg, 'err');
        return;
      }
      const scrollUp = Boolean(waScrollUpToggle && waScrollUpToggle.checked);
      setProgress(true, 45, scrollUp ? 'سحب الرسائل الأقدم ومزامنة الجروب...' : 'مراجعة رسائل الجروب الحالي...');
      const res = await new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, { type: 'MASAR_WA_SYNC_CURRENT_GROUP', scrollUp }, (r) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: 'أعد تحميل تبويب WhatsApp Web (F5) ثم أعد المحاولة.' });
          } else {
            resolve(r || { ok: false, error: 'لم يرد سكربت واتساب.' });
          }
        });
      });
      if (!res.ok) {
        if (waSyncStatus) { waSyncStatus.style.color = 'var(--bad)'; waSyncStatus.textContent = res.error || 'تعذر المزامنة'; }
        setStatus('تعذر مزامنة جروب واتساب:\n' + (res.error || 'خطأ غير معروف'), 'err');
        return;
      }
      const summaryLine =
        'تمت مزامنة ' + (res.chatAddedCount || 0) + ' رسالة جديدة · تخطي ' + (res.chatDuplicateCount || 0) + ' مكررة' +
        (res.addedCount ? (' · +' + res.addedCount + ' موعد/مهمة') : '');
      if (waSyncStatus) {
        waSyncStatus.style.color = 'var(--good)';
        waSyncStatus.textContent = '✓ ' + (res.groupName || 'WhatsApp') + ': ' + summaryLine;
      }
      setStatus('تمت مزامنة جروب «' + (res.groupName || 'WhatsApp') + '» إلى مسار ✓\n• ' + summaryLine, 'ok');
    } catch (e) {
      const errTxt = 'خطأ: ' + (e && e.message ? e.message : String(e));
      if (waSyncStatus) { waSyncStatus.style.color = 'var(--bad)'; waSyncStatus.textContent = errTxt; }
      setStatus(errTxt, 'err');
    } finally {
      setProgress(false);
      setBusy(false);
    }
  });
}

// =========================================================
// RESILIENT BACKGROUND MULTI-COURSE & CATALOG JOBS
// =========================================================
if (smartAllBtn) smartAllBtn.addEventListener('click', () => { void startBackgroundJob('smart_all', false); });
sweepPostsBtn.addEventListener('click', () => { void startBackgroundJob('sweep_posts', false); });
sweepSharedBtn.addEventListener('click', () => { void startBackgroundJob('sweep_shared', false); });
if (previewDiffCatalogBtn) previewDiffCatalogBtn.addEventListener('click', () => { void startBackgroundJob('preview_catalog_diff', true); });
if (publishAllCatalogBtn) publishAllCatalogBtn.addEventListener('click', () => { void startBackgroundJob('publish_catalog_all', true); });
if (publishOpenCatalogBtn) publishOpenCatalogBtn.addEventListener('click', () => { void startBackgroundJob('publish_catalog_open', true); });
if (confirmDiffPublishBtn) confirmDiffPublishBtn.addEventListener('click', () => { void startBackgroundJob('publish_diff_confirmed', true); });

// =========================================================
// TOOLS: DIAGNOSTICS + SETTINGS BACKUP (secrets are never included)
// =========================================================
const BACKUP_TEXT_KEYS = ['appUrl', 'catalogUrl', 'waGroups', 'catalogPublishMode'];
const BACKUP_LIST_KEYS = ['confirmedCourses', 'excludedCourses', 'catalogCourses'];

async function showInToolsBox(text, doneMsg) {
  $('toolsBox').value = text;
  try {
    await navigator.clipboard.writeText(text);
    setStatus(doneMsg + ' واتنسخ ✓', 'ok');
  } catch {
    setStatus(doneMsg + ' في المربع، انسخه يدوياً.', 'ok');
  }
}

// Runs inside the page: counts what the scrapers can actually see
function probePage() {
  const n = (sel) => document.querySelectorAll(sel).length;
  return {
    host: location.hostname,
    teamsTree: n('[role="treeitem"]'),
    teamsPosts: n('[data-tid="channel-pane-message"], [data-tid="post-message-container"]'),
    tabs: n('[role="tab"]'),
    fileRows: n('[data-automationid="DetailsRow"], [role="row"][aria-rowindex]'),
    waMain: n('#main'),
    waMessages: n('#main .message-in, #main .message-out, #main [data-testid="msg-container"]'),
    waDataIds: n('#main [data-id]'),
  };
}

$('diagBtn').addEventListener('click', async () => {
  setStatus('جاري الفحص...');
  const cfg = await sendMsgPromise({ type: 'MASAR_GET_CONFIG' });
  const st = await chrome.storage.local.get(['masarSafetyBreaker']);
  const lines = [
    'مسار ' + chrome.runtime.getManifest().version + ' — ' + new Date().toLocaleString('ar-EG'),
    'برنامج مسار: ' + (cfg.desktopOnline ? 'متصل' : 'غير متصل'),
    'رمز المزامنة: ' + (cfg.syncToken ? 'موجود' : 'غير موجود'),
    'كلمة مرور الأدمن: ' + (cfg.hasAdminPasscode ? 'موجودة' : 'غير موجودة'),
    'المزامنة التلقائية: ' + (cfg.autoSync ? 'شغالة' : 'مقفولة'),
    'مواد عندي: ' + (cfg.confirmedCourses || []).length,
    'إيقاف وقائي: ' + (st.masarSafetyBreaker?.tripped ? st.masarSafetyBreaker.reason : 'لا'),
    'ملفات PDF فاشلة: ' + (cfg.pdfQueueStats?.failed || 0),
  ];
  const { tab, err } = await getActiveTeamsTab(true);
  if (err) {
    lines.push('التبويب: ' + err);
  } else {
    try {
      const target = { tabId: tab.id, allFrames: true };
      for (const fr of await chrome.scripting.executeScript({ target, func: probePage })) {
        if (fr.result) lines.push('إطار: ' + JSON.stringify(fr.result));
      }
      for (const fr of await chrome.scripting.executeScript({ target, func: inlineFrameScanner, args: [[]] })) {
        const r = fr.result;
        if (!r || !(r.activeCourse || r.courses?.length || r.items?.length)) continue;
        lines.push('المادة/الجروب: ' + (r.activeCourse || 'لم تُكتشف') + ' · مواد: ' + (r.courses?.length || 0) + ' · منشورات: ' + (r.items?.length || 0));
      }
      for (const fr of await chrome.scripting.executeScript({ target, func: () => ({ spHost: location.hostname, hasSpCtx: Boolean(window._spPageContextInfo), spTitle: (window._spPageContextInfo && window._spPageContextInfo.webTitle) || '', spPath: (window._spPageContextInfo && window._spPageContextInfo.webServerRelativeUrl) || '' }) })) {
        const s = fr.result;
        if (s && /sharepoint/i.test(s.spHost || '')) lines.push('SharePoint: ' + s.spHost + ' · title=' + s.spTitle + ' · path=' + s.spPath);
      }
    } catch (e) {
      lines.push('تعذر فحص الصفحة: ' + e.message);
    }
  }
  (cfg.syncLog || []).slice(0, 5).forEach((l) => lines.push('سجل: ' + (l.title || '') + ' — ' + (l.detail || '')));
  await showInToolsBox(lines.join('\n'), 'التقرير جاهز');
});

$('exportCfgBtn').addEventListener('click', async () => {
  const data = await chrome.storage.local.get([...BACKUP_TEXT_KEYS, ...BACKUP_LIST_KEYS, 'autoSync']);
  await showInToolsBox(JSON.stringify(data), 'نسخة الإعدادات جاهزة (بدون الرمز وكلمة المرور)');
});

$('importCfgBtn').addEventListener('click', async () => {
  try {
    const data = JSON.parse($('toolsBox').value);
    const clean = {};
    for (const k of BACKUP_TEXT_KEYS) if (typeof data[k] === 'string') clean[k] = data[k];
    for (const k of BACKUP_LIST_KEYS) if (Array.isArray(data[k])) clean[k] = data[k].filter((x) => typeof x === 'string');
    if (typeof data.autoSync === 'boolean') clean.autoSync = data.autoSync;
    if (!Object.keys(clean).length) throw new Error('empty');
    await chrome.storage.local.set(clean);
    location.reload();
  } catch {
    setStatus('النص في المربع مش نسخة إعدادات صالحة.', 'err');
  }
});
"""

    teams_net_hook_js = r"""// Masar Read-Only MAIN-World Network Observer for Microsoft Teams (v4.0)
// STRICTLY READ-ONLY: never modifies outgoing requests, never reads or stores auth headers/tokens.
(() => {
  if (window.__masarTeamsNetHookInstalled) return;
  window.__masarTeamsNetHookInstalled = true;
  const MAX_JSON_BYTES = 3 * 1024 * 1024;
  const interestingRe = /(conversations|messages|assignments|submissions|calendarView|events|classes)/i;

  function stripHtml(raw) {
    return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function emit(kind, items) {
    if (!Array.isArray(items) || items.length === 0) return;
    try {
      window.postMessage({ __masarTeamsNet: true, kind, items: items.slice(0, 40) }, location.origin);
    } catch {}
  }

  function parsePayload(url, data) {
    if (!data || typeof data !== 'object') return;
    const u = String(url || '').toLowerCase();

    if (Array.isArray(data.messages)) {
      const out = [];
      for (const m of data.messages) {
        if (!m || !m.content) continue;
        const body = stripHtml(m.content);
        if (body.length < 10) continue;
        let files = [];
        let props = {};
        try {
          props = typeof m.properties === 'string' ? JSON.parse(m.properties) : (m.properties || {});
          const rawFiles = typeof props.files === 'string' ? JSON.parse(props.files) : (props.files || []);
          if (Array.isArray(rawFiles)) {
            files = rawFiles.map((f) => ({
              name: String(f.fileName || f.title || '').slice(0, 140),
              url: String(f.objectUrl || f.filePreviewUrl || '').startsWith('https://') ? String(f.objectUrl || f.filePreviewUrl) : '',
            })).filter((f) => f.name || f.url);
          }
        } catch {}
        const rootId = String(m.rootMessageId || m.replyToId || (props && props.rootMessageId) || '');
        out.push({
          externalMessageId: m.id ? ('teams:msg:' + String(m.id)) : '',
          postedAt: String(m.originalarrivaltime || m.composetime || ''),
          lastModifiedAt: String(m.version || m.editedtime || m.originalarrivaltime || ''),
          author: String(m.imdisplayname || '').slice(0, 120),
          isReply: Boolean(rootId && m.id && rootId !== String(m.id)),
          body: body.slice(0, 3000),
          attachmentMeta: files,
        });
      }
      if (out.length) emit('messages', out);
      return;
    }

    const valList = Array.isArray(data.value) ? data.value : (Array.isArray(data.assignments) ? data.assignments : null);
    if (valList && valList.length > 0) {
      if (u.includes('assignment')) {
        const assigns = [];
        for (const a of valList) {
          if (!a || !(a.displayName || a.title)) continue;
          const resList = Array.isArray(a.resources) ? a.resources : [];
          const attMeta = resList.map((r) => ({
            name: String((r && (r.displayName || (r.resource && r.resource.displayName))) || '').slice(0, 140),
            url: String((r && r.resource && (r.resource.fileUrl || r.resource.link)) || ''),
          })).filter((x) => x.name || x.url.startsWith('https://'));
          assigns.push({
            externalMessageId: a.id ? ('teams:assign:' + String(a.id)) : '',
            title: String(a.displayName || a.title).slice(0, 200),
            type: 'assignment',
            dueAt: String(a.dueDateTime || ''),
            lastModifiedAt: String(a.lastModifiedDateTime || ''),
            status: String(a.status || ''),
            maxPoints: a.grading && a.grading.maxPoints ? Number(a.grading.maxPoints) : null,
            completedHint: /submitted|turned|returned/i.test(String(a.status || '')),
            notes: stripHtml(a.instructions && a.instructions.content ? a.instructions.content : '').slice(0, 2000),
            attachmentMeta: attMeta,
            structured: true,
          });
        }
        if (assigns.length) emit('assignments', assigns);
        return;
      }

      if (u.includes('calendar') || u.includes('events')) {
        const evs = [];
        for (const ev of valList) {
          if (!ev || !ev.subject) continue;
          let startIso = (ev.start && ev.start.dateTime) ? String(ev.start.dateTime) : '';
          const tz = (ev.start && ev.start.timeZone) ? String(ev.start.timeZone).toUpperCase() : '';
          if (startIso && tz === 'UTC' && !/[Z+\-]\d{0,4}$/i.test(startIso)) {
            startIso = startIso + 'Z';
          }
          evs.push({
            externalMessageId: ev.id ? ('teams:cal:' + String(ev.id)) : '',
            title: String(ev.subject).slice(0, 200),
            type: 'announcement',
            dueAt: startIso,
            notes: String((ev.onlineMeeting && ev.onlineMeeting.joinUrl) || ev.webLink || '').slice(0, 500),
            structured: true,
          });
        }
        if (evs.length) emit('calendar', evs);
      }
    }
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function (...args) {
      const resp = await origFetch.apply(this, args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        if (resp && resp.ok && interestingRe.test(reqUrl)) {
          const ct = String(resp.headers.get('content-type') || '').toLowerCase();
          const cl = Number(resp.headers.get('content-length') || 0);
          if (ct.includes('application/json') && cl <= MAX_JSON_BYTES) {
            resp.clone().json().then((j) => parsePayload(reqUrl, j)).catch(() => {});
          }
        }
      } catch {}
      return resp;
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__masarUrl = String(url || '');
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__masarUrl && interestingRe.test(this.__masarUrl)) {
      this.addEventListener('load', () => {
        try {
          if (this.status >= 200 && this.status < 300) {
            const ct = String(this.getResponseHeader('content-type') || '').toLowerCase();
            if (ct.includes('application/json') && this.responseText && this.responseText.length <= MAX_JSON_BYTES) {
              parsePayload(this.__masarUrl, JSON.parse(this.responseText));
            }
          }
        } catch {}
      }, { once: true });
    }
    return origSend.apply(this, arguments);
  };
})();
"""

    teams_content_js = r"""// Passive Automatic Background Watcher & Clipper for Microsoft Teams & SharePoint v4.0
const capturedNetItems = { messages: [], assignments: [], calendar: [], channelUrl: '' };

function isAllowedPdfFetchUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    if (p.protocol !== 'https:') return false;
    const h = p.hostname.toLowerCase();
    return (
      h === 'sharepoint.com' || h.endsWith('.sharepoint.com')
      || h === 'sharepoint-df.com' || h.endsWith('.sharepoint-df.com')
      || h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')
      || h === 'teams.cloud.microsoft' || h === 'onedrive.cloud.microsoft' || h === 'teams.live.com'
      || h === 'assignments.onenote.com'
      || h === 'drive.google.com' || h === 'docs.google.com' || h.endsWith('.googleusercontent.com')
      || h === 'onedrive.live.com' || h === '1drv.ms'
    );
  } catch {
    return false;
  }
}

window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || !e.data || !e.data.__masarTeamsNet) return;
  const kind = e.data.kind;
  const items = Array.isArray(e.data.items) ? e.data.items : [];
  if (kind === 'messages' && capturedNetItems.channelUrl && capturedNetItems.channelUrl !== location.href) {
    capturedNetItems.messages = [];
  }
  capturedNetItems.channelUrl = location.href;
  if (kind && capturedNetItems[kind] && items.length) {
    capturedNetItems[kind] = [...items, ...capturedNetItems[kind]].slice(0, 40);
    scheduleTeamsAutoSync();
  }
});

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'MASAR_FETCH_PDF_BYTES' && msg.url) {
      (async () => {
        try {
          const u = String(msg.url || '').trim();
          const restVal = String(msg.restValueUrl || '').trim();
          if (!isAllowedPdfFetchUrl(u) && !isAllowedPdfFetchUrl(restVal)) { sendResponse({ ok: false }); return; }
          const candidates = [];
          // 1. Prefer canonical SharePoint REST $value endpoint (most reliable same-origin binary download)
          if (restVal && isAllowedPdfFetchUrl(restVal)) {
            candidates.push(restVal);
          }
          // 2. SharePoint download.aspx fallback
          if (/sharepoint\.com/i.test(u) && !/download\.aspx/i.test(u)) {
            try {
              const p = new URL(u);
              const ms = p.pathname.match(/^(\/(?:sites|teams)\/[^/]+)/i);
              if (ms && /\.pdf$/i.test(decodeURIComponent(p.pathname))) {
                candidates.push(p.origin + ms[1] + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(decodeURIComponent(p.pathname)));
              }
            } catch {}
          }
          if (u && isAllowedPdfFetchUrl(u)) candidates.push(u);
          for (const cand of candidates) {
            const resp = await fetch(cand, { credentials: 'include' });
            if (resp.status === 401 || resp.status === 429 || (resp.redirected && /^https:\/\/(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)\//i.test(resp.url || ''))) {
              sendResponse({ ok: false, circuitBroken: true, status: (resp.status === 401 || resp.status === 429) ? resp.status : 401 });
              return;
            }
            if (!resp.ok) continue;
            const clLen = Number(resp.headers.get('content-length') || 0);
            if (clLen > 26214400) continue;
            const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
            if (ctype.includes('text/html')) continue;
            const blob = await resp.blob();
            if (!blob || blob.size < 400 || blob.size > 26214400) continue;
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
            if (!isPdfMagic) continue;
            let bin = '';
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            sendResponse({ ok: true, base64Data: btoa(bin), mimeType: 'application/pdf', sizeBytes: blob.size });
            return;
          }
          sendResponse({ ok: false });
        } catch {
          sendResponse({ ok: false });
        }
      })();
      return true;
    }
  });
}

function injectTeamsClipBadges() {
  const host = location.hostname.toLowerCase();
  if (host.includes('sharepoint.com') || host.includes('sharepoint-df.com')) return;
  const nodes = document.querySelectorAll('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="assignment-card"]');
  nodes.forEach((node) => {
    if (node.dataset.masarBound) return;
    if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
    node.dataset.masarBound = '1';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '+ مسار';
    b.style.cssText = 'position:relative;margin:4px 6px;padding:2px 8px;border-radius:999px;border:1px solid #49549c;background:#202748;color:#d2d9ff;font-size:11px;font-weight:700;cursor:pointer;z-index:5;';
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const text = (node.innerText || '').replace(/(?:\+|✓ في) مسار/g, '').trim();
      if (text.length < 6) return;
      b.disabled = true;
      b.style.opacity = '0.5';
      const activeCourse = detectActiveCourseAndPosts().activeCourse || '';
      const links = Array.from(node.querySelectorAll('a[href]')).map((a) => a.href).filter((h) => h.startsWith('https://')).slice(0, 8);
      safeSendExtMsg({
        type: 'MASAR_PUSH_SYNC',
        sourceType: 'teams',
        sourceName: activeCourse || 'Microsoft Teams',
        activeCourse,
        confirmedCoursesOnly: true,
        courses: activeCourse ? [activeCourse] : [],
        items: [{ sourceName: activeCourse, courseGuess: activeCourse, rawText: text.slice(0, 3000), attachmentUrls: links, manualClip: true }],
        force: true,
      }, (resp) => {
        b.disabled = false;
        b.style.opacity = '1';
        b.textContent = (resp && resp.ok) ? '✓ في مسار' : '+ مسار';
        if (resp && resp.ok) {
          b.style.background = '#112922';
          b.style.borderColor = '#205745';
          b.style.color = '#7de6c3';
        }
      });
    });
    node.appendChild(b);
  });
}

function detectActiveCourseAndPosts() {
  const ignoreRe = /^(general|posts|files|shared|assignments|grades|home page|activity|chat|teams|all teams|calendar|calls|microsoft teams|عامة|المنشورات|الملفات|الواجبات|جميع الفرق)$/i;
  const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const host = location.hostname.toLowerCase();
  const isSp = host.includes('sharepoint.com') || host.includes('sharepoint-df.com');

  let activeCourse = '';
  if (isSp && window._spPageContextInfo && window._spPageContextInfo.webTitle) {
    const wt = clean(window._spPageContextInfo.webTitle);
    if (wt && !ignoreRe.test(wt)) activeCourse = wt;
  }
  if (!activeCourse && !isSp) {
    for (const sel of ['[data-tid="channel-header-team-name"]', '[data-tid="team-channel-header"] [dir="auto"]', '[data-tid="team-header-title"]', '[data-tid="channel-header-title"]']) {
      const el = document.querySelector(sel);
      const txt = clean(el ? el.textContent : '');
      if (txt.length >= 3 && txt.length <= 100 && !ignoreRe.test(txt)) { activeCourse = txt; break; }
    }
    if (!activeCourse && document.title) {
      const parts = document.title.split('|').map(clean).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
      if (parts.length > 0) activeCourse = parts[parts.length - 1];
    }
  }

  const items = [], links = new Set(), seen = new Set();
  if (!isSp) {
    const mainPane = document.querySelector('[data-tid="message-pane-list-viewport"]') || document.querySelector('[data-tid="channel-pane-viewport"]') || document.querySelector('[role="main"]');
    const academicRe = /due|deadline|assign|hw|homework|project|report|lab|sheet|task|presentation|exam|quiz|midterm|final|submit|submission|upload|form|pdf|doc|ppt|xls|mp4|zip|points|grade|grades|marks|scores|results|turned in|handed in|lecture|\blec\b|slides|recording|video|section|\bsec\b|material|notes|summary|chapter|موعد|تسليم|واجب|تكليف|اسايمنت|أساينمنت|ريبورت|تقرير|بروجكت|مشروع|لاب|برزنتيشن|امتحان|كويز|ميدتيرم|فاينال|شيت|درجة|درجات|نتائج|نتيجة|تم التسليم|مطلوب|مرفق|لينك|رابط|محاضرة|محاضرات|سكشن|سلايدز|فيديو|ريكورد|تسجيل|ماتيريال|ملخص|ملف|شابتر/i;
    const fileCardSel = '[data-tid*="attachment"], [data-tid*="file-card"], [data-tid*="file-attachment"], [data-tid*="file-preview"], [aria-label*=".pdf" i], [aria-label*=".doc" i], [aria-label*=".ppt" i], [aria-label*=".mp4" i]';
    if (mainPane) {
      mainPane.querySelectorAll('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid="chat-pane-message"], [data-tid*="assignment"], [data-test*="assignment"], article').forEach((node) => {
        if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
        const text = (node.innerText || '').replace(/(?:\+|✓ في) مسار/g, '').trim();
        const hasFileCard = Boolean(node.querySelector(fileCardSel));
        if (!text || text.length < 15 || text.length > 3500 || seen.has(text) || (!academicRe.test(text) && !hasFileCard)) return;
        seen.add(text);
        const postLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
          url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
        })).filter((m) => m.url.startsWith('https://') && !m.url.startsWith('https://teams.microsoft.com/#'));
        const seenCardNames = new Set(postLinkMeta.map((m) => m.name.toLowerCase()));
        node.querySelectorAll(fileCardSel).forEach((el) => {
          if (el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
          const fileNameReG = /([A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 _().\-]{2,110}?\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|png|jpe?g|txt|java|py|cpp))(?![A-Za-z0-9])/gi;
          const linkEl = el.closest('a[href]') || el.querySelector('a[href]');
          const href = (linkEl && linkEl.href && linkEl.href.startsWith('https://') && linkEl.href !== location.href) ? linkEl.href : '';
          for (const rawSrc of [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent]) {
            if (!rawSrc) continue;
            const cand = String(rawSrc).replace(/The message has (?:an|\d+) attachments?\.?\s*/gi, ' ');
            for (const fm of cand.matchAll(fileNameReG)) {
              const fname = clean(fm[1]);
              if (!fname || seenCardNames.has(fname.toLowerCase())) continue;
              seenCardNames.add(fname.toLowerCase());
              postLinkMeta.push({ url: href, name: fname.slice(0, 140) });
            }
          }
        });
        const postLinks = Array.from(new Set(postLinkMeta.map((m) => m.url).filter((u) => u && u !== location.href)));
        postLinks.forEach((l) => links.add(l));
        const timeEl = node.querySelector('time[datetime], time, [data-tid="message-timestamp"]');
        const postedAt = timeEl ? (timeEl.getAttribute('datetime') || timeEl.getAttribute('title') || clean(timeEl.textContent)).slice(0, 60) : '';
        const authorContainer = node.closest('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="channel-message"], article, [role="listitem"]') || node;
        const authorCandidates = Array.from(authorContainer.querySelectorAll('[data-tid="message-author-name"], [data-tid*="author-name"], [data-tid*="sender-name"]'));
        const authorEl = authorCandidates.find((el) => !el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) || null;
        const author = clean(authorEl ? (authorEl.getAttribute('title') || authorEl.textContent) : '').slice(0, 120);
        const isAssignmentCard = Boolean(
          (node.matches && node.matches('[data-tid*="assignment"], [data-test*="assignment"], [class*="assignment-card"]'))
          || node.querySelector('[data-tid*="assignment-card"], [data-test*="assignment"]')
        );
        items.push({
          sourceName: activeCourse, courseGuess: activeCourse,
          author, isAssignmentCard,
          rawText: (postedAt ? '[Posted: ' + postedAt + ']\n' + text : text).slice(0, 3000),
          attachmentUrls: postLinks.slice(0, 8), attachmentMeta: postLinkMeta.slice(0, 10),
          completedHint: /turned in|handed in|completed|تم التسليم|مكتمل/i.test(text),
        });
      });
    }
  }

  const sharedFiles = [];
  const fileExtRe = /\.(pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|avi|png|jpe?g|txt|java|py|cpp|ipynb)$/i;
  const isSpSharedHost = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(host) || host === 'onedrive.cloud.microsoft' || host === 'onedrive.live.com';
  const bcNodes = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, nav[aria-label*="breadcrumb" i] button'));
  const bcParts = bcNodes.map((n) => clean(n.textContent)).filter((t) => t && t.length <= 60 && !/^(documents|المستندات)$/i.test(t));
  const curFolder = bcParts.length ? bcParts[bcParts.length - 1] : 'General';
  const rowQuery = isSpSharedHost
    ? '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex], [role="grid"] [role="row"], [role="treegrid"] [role="row"], [data-testid="list-row"], [data-automationid="list-row"]'
    : '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex]';
  const isSpDownloadHost = (u) => {
    try { return /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(new URL(u).hostname); } catch { return false; }
  };
  document.querySelectorAll(rowQuery).forEach((row) => {
    if (row.getAttribute('aria-rowindex') === '1' || row.querySelector('[role="columnheader"]')) return;
    const nameEl = row.querySelector('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [data-automationid="field-LinkFilename"], [data-automationid*="LinkFilename" i], [data-automationid*="heroField" i]')
      || row.querySelector('[role="rowheader"] button, [role="rowheader"] a, [role="rowheader"] [title], [role="rowheader"]')
      || row.querySelector('[role="gridcell"] button, [role="gridcell"] a')
      || row.querySelector('button[title*="."], a[title*="."], span[title*="."]');
    const rawNameAttr = nameEl ? nameEl.getAttribute('title') : '';
    const rawNameText = nameEl ? nameEl.textContent : '';
    const titleChild = (nameEl && !rawNameAttr && !fileExtRe.test(clean(rawNameText))) ? nameEl.querySelector('[title]') : null;
    const nm = clean(rawNameAttr || (titleChild && titleChild.getAttribute('title')) || rawNameText);
    if (!nm || !fileExtRe.test(nm)) return;
    const linkEl = row.querySelector('a[href^="https://"]');
    const rowUrl = linkEl ? linkEl.href : location.href;
    const cells = Array.from(row.querySelectorAll('[role="gridcell"], [data-automationid="DetailsRowCell"]')).filter((c) => !nameEl || !c.contains(nameEl)).map((c) => clean(c.textContent)).filter((c) => c && c !== nm);
    sharedFiles.push({
      name: nm.slice(0, 140), folder: curFolder, courseGuess: activeCourse,
      downloadUrl: isSpDownloadHost(rowUrl) ? rowUrl : '', viewUrl: rowUrl,
      modifiedAt: cells[0] || '', modifiedBy: cells[1] || '',
    });
  });

  return { activeCourse, channelUrl: location.href, items: items.slice(0, 20), sharedFiles: sharedFiles.slice(0, 40), links: Array.from(links).slice(0, 25) };
}

let autoTimer = null;
let autoFirstQueuedAt = 0;
let lastTrackedHref = location.href;
let lastTrackedCourse = '';
let lastAutoDeepKey = '';
let lastAutoDeepAt = 0;

function safeSendExtMsg(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) return;
      if (typeof cb === 'function') cb(resp);
    });
  } catch {}
}

function isCurrentlyViewingShared() {
  const host = String(location.hostname || '').toLowerCase();
  const isSpSharedHost = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(host)
    || host === 'onedrive.cloud.microsoft'
    || host === 'onedrive.live.com';
  if (isSpSharedHost) {
    return window.innerWidth > 0 && window.innerHeight > 0;
  }
  const tabs = document.querySelectorAll('[role="tablist"] [role="tab"][aria-selected="true"], [data-tid*="channel-tab"][aria-selected="true"], [role="tab"][aria-selected="true"]');
  for (const t of tabs) {
    const rect = t.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
    const lbl = String(t.textContent || t.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    if (/^shared(?:\s|$)|^files(?:\s|$)|^(?:المشتركة|الملفات)$/i.test(lbl)) return true;
  }
  return false;
}

function runTeamsAutoSyncNow() {
  autoTimer = null;
  autoFirstQueuedAt = 0;
  if (document.hidden) return;
  safeSendExtMsg({ type: 'MASAR_GET_CONFIG' }, (cfg) => {
    if (!cfg || !cfg.autoSync) return;
    const confirmed = Array.isArray(cfg.confirmedCourses) ? cfg.confirmedCourses : [];
    const excluded = new Set((Array.isArray(cfg.excludedCourses) ? cfg.excludedCourses : []).map((x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean));
    if (!confirmed.length) return;
    const result = detectActiveCourseAndPosts();
    const courseChanged = Boolean(result.activeCourse && lastTrackedCourse && result.activeCourse !== lastTrackedCourse);
    if ((capturedNetItems.channelUrl && capturedNetItems.channelUrl !== location.href) || courseChanged) {
      capturedNetItems.messages = [];
      capturedNetItems.channelUrl = location.href;
    }
    if (result.activeCourse) lastTrackedCourse = result.activeCourse;
    const activeLower = (result.activeCourse || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (activeLower && excluded.has(activeLower)) return;
    const matchedCourse = confirmed.find((c) => {
      const cl = String(c || '').replace(/\s+/g, ' ').trim().toLowerCase();
      return cl && !excluded.has(cl) && activeLower && (activeLower.includes(cl) || cl.includes(activeLower));
    }) || '';
    if (isCurrentlyViewingShared()) {
      const deepKey = (matchedCourse || result.activeCourse || location.hostname) + '|' + location.pathname;
      if (deepKey !== lastAutoDeepKey || (Date.now() - lastAutoDeepAt) > 120000) {
        lastAutoDeepKey = deepKey;
        lastAutoDeepAt = Date.now();
        safeSendExtMsg({ type: 'MASAR_AUTO_DEEP_SHARED', courseName: matchedCourse || result.activeCourse || '' });
      }
    }
    const structured = [...capturedNetItems.assignments, ...capturedNetItems.calendar];
    if (!matchedCourse) {
      if (!structured.length) return;
      capturedNetItems.assignments = [];
      capturedNetItems.calendar = [];
      safeSendExtMsg({
        type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: 'Microsoft Teams', activeCourse: '',
        channelUrl: location.href, confirmedCoursesOnly: true, courses: [],
        items: [], structuredItems: structured.map((st) => ({ ...st, courseGuess: st.courseGuess || '' })),
        sharedFiles: [], pageLinks: [], force: false,
      });
      return;
    }
    const netMsgItems = capturedNetItems.messages.map((m) => ({
      externalMessageId: m.externalMessageId || '',
      lastModifiedAt: m.lastModifiedAt || '',
      sourceName: matchedCourse,
      courseGuess: matchedCourse,
      author: String(m.author || '').slice(0, 120),
      isReply: Boolean(m.isReply),
      rawText: (m.postedAt ? '[Posted: ' + m.postedAt + ']\n' : '') + m.body,
      attachmentMeta: m.attachmentMeta || [],
      attachmentUrls: (m.attachmentMeta || []).map((x) => x.url).filter(Boolean),
    }));
    const mergedItems = [...netMsgItems, ...result.items].slice(0, 30);
    if (!mergedItems.length && !result.sharedFiles.length && !structured.length) return;
    capturedNetItems.assignments = [];
    capturedNetItems.calendar = [];
    safeSendExtMsg({
      type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: matchedCourse, activeCourse: matchedCourse,
      channelUrl: result.channelUrl || location.href, confirmedCoursesOnly: true, courses: [matchedCourse],
      items: mergedItems.map((it) => ({ ...it, courseGuess: matchedCourse })),
      structuredItems: structured.map((st) => ({ ...st, courseGuess: st.courseGuess || '' })),
      sharedFiles: result.sharedFiles.map((sf) => ({ ...sf, courseGuess: matchedCourse })),
      pageLinks: result.links, force: false,
    });
  });
}

function scheduleTeamsAutoSync(immediate = false) {
  if (document.hidden) return;
  injectTeamsClipBadges();
  const now = Date.now();
  if (location.href !== lastTrackedHref) {
    lastTrackedHref = location.href;
    capturedNetItems.messages = [];
    capturedNetItems.channelUrl = location.href;
    immediate = true;
  }
  if (!autoFirstQueuedAt) autoFirstQueuedAt = now;
  const elapsed = now - autoFirstQueuedAt;
  // Max-wait cap (6s): prevent noisy Teams DOM mutations from infinitely starving Course #2+ auto-sync
  if (immediate || elapsed >= 6000) {
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(runTeamsAutoSyncNow, immediate ? 1200 : 150);
    return;
  }
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = setTimeout(runTeamsAutoSyncNow, 2500);
}

// SPA route change listeners so navigating between courses always resets stale state and triggers a fresh scan
const origPushState = history.pushState;
if (typeof origPushState === 'function') {
  history.pushState = function (...args) {
    const ret = origPushState.apply(this, args);
    scheduleTeamsAutoSync(true);
    return ret;
  };
}
const origReplaceState = history.replaceState;
if (typeof origReplaceState === 'function') {
  history.replaceState = function (...args) {
    const ret = origReplaceState.apply(this, args);
    scheduleTeamsAutoSync(true);
    return ret;
  };
}
window.addEventListener('popstate', () => scheduleTeamsAutoSync(true));
window.addEventListener('hashchange', () => scheduleTeamsAutoSync(true));

scheduleTeamsAutoSync(false);
const observer = new MutationObserver(() => scheduleTeamsAutoSync(false));
if (document.body) observer.observe(document.body, { childList: true, subtree: true });
"""

    whatsapp_blob_hook_js = r"""// Passive MAIN-world Blob Observer for WhatsApp Web PDF/Image Previews & Downloads (v4.0 — Anti-Ban safe)
(() => {
  if (window.__masarWaBlobHookInstalled) return;
  window.__masarWaBlobHookInstalled = true;
  const blobMeta = new Map();
  const postedUrls = new Set();
  const origCreate = URL.createObjectURL.bind(URL);

  URL.createObjectURL = function (obj) {
    const url = origCreate(obj);
    try {
      if (obj instanceof Blob && obj.size >= 400 && obj.size <= 26214400) {
        const mime = String(obj.type || '').toLowerCase();
        if (mime === 'application/pdf' || mime.startsWith('image/') || mime === 'application/octet-stream') {
          if (blobMeta.size >= 50) {
            const firstKey = blobMeta.keys().next().value;
            blobMeta.delete(firstKey);
          }
          blobMeta.set(url, { mime, size: obj.size, ts: Date.now() });
          if (mime === 'application/pdf' && !postedUrls.has(url)) {
            postedUrls.add(url);
            window.postMessage({ __masarWaBlob: true, blobUrl: url, name: '', mime: 'application/pdf' }, 'https://web.whatsapp.com');
          }
        }
      }
    } catch {}
    return url;
  };

  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try {
      const href = String(this.href || '');
      if (href.startsWith('blob:') && !postedUrls.has(href + '|dl')) {
        const meta = blobMeta.get(href) || {};
        const dlName = String(this.download || '').trim();
        if (/\.(pdf|png|jpe?g|webp)$/i.test(dlName) || meta.mime === 'application/pdf') {
          postedUrls.add(href + '|dl');
          window.postMessage({
            __masarWaBlob: true,
            blobUrl: href,
            name: dlName || 'document.pdf',
            mime: meta.mime || 'application/pdf',
          }, 'https://web.whatsapp.com');
        }
      }
    } catch {}
    return origClick.apply(this, arguments);
  };
})();
"""

    whatsapp_content_js = r"""// Masar Hybrid WhatsApp Web Mirror Scraper & One-Click Group Sync v4.3
// Captures loaded & virtual-scrolled WhatsApp messages accurately as-is (sender, color, timestamps,
// date dividers, quoted replies, attachments) with deterministic deduplication and zero CORS fetches.

function waStableHash(str) {
  const s = String(str || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
}

function waNormPart(v, maxLen = 160) {
  return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, maxLen);
}

function waBuildDedupKey(groupName, sender, timestamp, textSnippet) {
  return 'msg:' + waStableHash([
    'whatsapp',
    waNormPart(groupName || 'whatsapp', 120),
    waNormPart(sender || '', 80),
    waNormPart(timestamp || '', 40),
    waNormPart(textSnippet || '', 140),
  ].join('|'));
}

function toWaAsciiDigits(s) {
  return String(s || '').replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return ch;
  });
}

function parseWaPreMetaTimestamp(preMeta, visibleTimeText, currentDateDivider) {
  const raw = toWaAsciiDigits(preMeta).trim();
  const mBracket = raw.match(/^\[([^\]]+)\]/);
  if (mBracket) {
    const inner = mBracket[1].trim();
    const parts = inner.split(/[,،]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      let timeStr = '';
      let dateStr = '';
      for (const p of parts) {
        if (/\d{1,2}:\d{2}/.test(p)) timeStr = p;
        else if (/\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4}/.test(p)) dateStr = p;
      }
      if (dateStr && timeStr) {
        const dParts = dateStr.split(/[\/.\-]/).map((n) => parseInt(n, 10));
        if (dParts.length === 3 && dParts.every((n) => !Number.isNaN(n))) {
          let year = dParts[2] < 100 ? (2000 + dParts[2]) : dParts[2];
          let month = dParts[1];
          let day = dParts[0];
          if (dParts[0] > 1900) { year = dParts[0]; month = dParts[1]; day = dParts[2]; }
          else if (dParts[0] > 12) { day = dParts[0]; month = dParts[1]; }
          else if (dParts[1] > 12) { month = dParts[0]; day = dParts[1]; }
          else if (/\b(?:am|pm)\b/i.test(timeStr)) { month = dParts[0]; day = dParts[1]; }
          const tMatch = timeStr.match(/(\d{1,2}):(\d{2})\s*(am|pm|ص|م)?/i);
          if (tMatch) {
            let hh = parseInt(tMatch[1], 10);
            const mm = parseInt(tMatch[2], 10);
            const ampm = String(tMatch[3] || '').toLowerCase();
            if ((ampm === 'pm' || ampm === 'م') && hh < 12) hh += 12;
            if ((ampm === 'am' || ampm === 'ص') && hh === 12) hh = 0;
            const dt = new Date(year, month - 1, day, hh, mm, 0);
            if (!Number.isNaN(dt.getTime())) return dt.toISOString();
          }
        }
      }
    }
  }
  const divLow = String(currentDateDivider || '').trim().toLowerCase();
  if (divLow === 'today' || divLow === 'اليوم') {
    const vt = toWaAsciiDigits(visibleTimeText).trim();
    const vtMatch = vt.match(/^(\d{1,2}):(\d{2})\s*(am|pm|ص|م)?$/i);
    if (vtMatch) {
      const now = new Date();
      let hh = parseInt(vtMatch[1], 10);
      const mm = parseInt(vtMatch[2], 10);
      const ampm = String(vtMatch[3] || '').toLowerCase();
      if ((ampm === 'pm' || ampm === 'م') && hh < 12) hh += 12;
      if ((ampm === 'am' || ampm === 'ص') && hh === 12) hh = 0;
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
  }
  return '';
}

function sanitizeWaCssColor(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(?:#[0-9a-fA-F]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\))$/.test(s)) {
    const low = s.toLowerCase().replace(/\s+/g, '');
    if (low === 'rgb(255,255,255)' || low === 'rgb(0,0,0)' || low === 'rgba(0,0,0,0)' || low === '#fff' || low === '#ffffff' || low === '#000' || low === '#000000') {
      return '';
    }
    return s;
  }
  return '';
}

function extractWaSenderColor(node) {
  try {
    const cand = node.querySelector('[data-testid="author"], span[dir="auto"][role="button"], [role="button"] span[dir="auto"]');
    if (!cand) return '';
    const styleColor = sanitizeWaCssColor(cand.style && cand.style.color);
    if (styleColor) return styleColor;
    const comp = window.getComputedStyle(cand);
    return sanitizeWaCssColor(comp && comp.color);
  } catch {
    return '';
  }
}

function getActiveWaGroupMeta() {
  const mainHdr = document.querySelector('#main header') || document.querySelector('header');
  if (!mainHdr) return { activeGroup: '', groupSubtitle: '', membersCount: 0 };
  const headerEl = mainHdr.querySelector('span[title], [dir="auto"]');
  const activeGroup = String(headerEl ? (headerEl.getAttribute('title') || headerEl.textContent) : '').trim();
  const headerSpans = Array.from(mainHdr.querySelectorAll('span[title], [dir="auto"]'));
  const rawWaSub = headerSpans.length > 1 ? String(headerSpans[1].getAttribute('title') || headerSpans[1].textContent || '').trim() : '';
  const membersMatch = rawWaSub.match(/(\d{1,5})\s*(?:members?|participants?|عضو|أعضاء|مشارك)/i);
  const membersCount = membersMatch ? Math.min(100000, parseInt(membersMatch[1], 10)) : (rawWaSub.includes(',') ? rawWaSub.split(',').length : 0);
  const groupSubtitle = membersCount > 0 ? (membersCount + ' عضو') : (rawWaSub.length <= 60 ? rawWaSub : '');
  return { activeGroup, groupSubtitle, membersCount };
}

async function waBlobToB64(blobUrl) {
  try {
    const bu = String(blobUrl || '');
    if (!bu.startsWith('blob:') || !bu.startsWith('blob:https://web.whatsapp.com/')) return null;
    const r = await fetch(blobUrl);
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!blob || blob.size < 400 || blob.size > 26214400) return null;
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { b64: btoa(bin), mime: isPdfMagic ? 'application/pdf' : (blob.type || 'image/jpeg'), isPdfMagic };
  } catch { return null; }
}

function findWaParentCaption(fnameHint) {
  const nodes = Array.from(document.querySelectorAll('[data-testid="msg-container"], [data-id], .message-in, .message-out')).slice(-40);
  const lowHint = String(fnameHint || '').toLowerCase();
  for (let i = nodes.length - 1; i >= 0; i--) {
    const txt = String(nodes[i].innerText || '').trim();
    if (lowHint && txt.toLowerCase().includes(lowHint)) {
      const capEl = nodes[i].querySelector('[data-testid="media-caption"], .selectable-text, [data-testid="msg-text"]');
      const preEl = nodes[i].querySelector('[data-pre-plain-text]');
      return {
        caption: capEl ? String(capEl.innerText || '').trim() : txt.slice(0, 500),
        preMeta: preEl ? String(preEl.getAttribute('data-pre-plain-text') || '').trim() : '',
        msgId: String(nodes[i].getAttribute('data-id') || '').slice(0, 120),
      };
    }
  }
  return { caption: '', preMeta: '', msgId: '' };
}

function findWaMessageScroller() {
  const direct = [
    document.querySelector('#main [data-tab="8"]'),
    document.querySelector('#main [role="application"]'),
  ].filter(Boolean);
  for (const el of direct) {
    if (el.scrollHeight > el.clientHeight + 40) return el;
  }
  const firstMsg = document.querySelector('#main [data-testid="msg-container"], #main .message-in, #main .message-out');
  let cur = firstMsg ? firstMsg.parentElement : null;
  while (cur && cur !== document.body) {
    try {
      const st = window.getComputedStyle(cur);
      if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 40) return cur;
    } catch {}
    cur = cur.parentElement;
  }
  return null;
}

function waitWaDomSettle(root, quietMs = 500, maxMs = 1300) {
  return new Promise((resolve) => {
    let done = false;
    let qTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (qTimer) clearTimeout(qTimer);
      try { obs.disconnect(); } catch {}
      resolve();
    };
    const obs = new MutationObserver(() => {
      if (qTimer) clearTimeout(qTimer);
      qTimer = setTimeout(finish, quietMs);
    });
    try { obs.observe(root || document.body, { childList: true, subtree: true }); } catch {}
    qTimer = setTimeout(finish, quietMs);
    setTimeout(finish, maxMs);
  });
}

const WA_DATE_DIVIDER_RE = /^(today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|اليوم|أمس|امس|الأحد|الاحد|الإثنين|الاثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|السبت|\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{1,2}\s+[A-Za-z\u0600-\u06FF]{3,12}(?:\s+\d{4})?)$/i;

function isWaDateDividerNode(el) {
  if (!el || el.querySelector('[data-testid="msg-container"], .message-in, .message-out, [data-pre-plain-text]')) return '';
  const txt = String(el.innerText || '').replace(/\s+/g, ' ').trim();
  if (!txt || txt.length > 36) return '';
  if (WA_DATE_DIVIDER_RE.test(txt)) return txt;
  return '';
}

function extractVisibleWaSnapshot(activeGroup, includeMediaBlobs = false) {
  const mainEl = document.querySelector('#main');
  if (!mainEl || !activeGroup) return [];
  const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|png|jpe?g|mp4|mkv|mp3|wav))/i;
  const rows = Array.from(mainEl.querySelectorAll('[role="row"], [data-testid="msg-container"], .message-in, .message-out'));
  const processedMsgEls = new Set();
  let currentDateDivider = '';
  let lastInSender = '';
  let lastInColor = '';
  const results = [];

  for (const row of rows) {
    const maybeDiv = isWaDateDividerNode(row);
    if (maybeDiv) {
      currentDateDivider = maybeDiv;
      continue;
    }
    const node = row.matches('[data-testid="msg-container"], .message-in, .message-out')
      ? row
      : row.querySelector('[data-testid="msg-container"], .message-in, .message-out');
    if (!node || processedMsgEls.has(node)) continue;
    processedMsgEls.add(node);

    const textEl = node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]');
    const rawBody = String(textEl ? textEl.innerText : node.innerText || '').replace(/\s*\+\s*(?:مسار|كتالوج|في الكتالوج)\s*/g, '').trim();
    const docEl = node.querySelector('[data-testid="document-thumb"], [title*=".pdf" i], [title*=".doc" i], [title*=".xls" i], [title*=".ppt" i], [title*=".zip" i]');
    const imgEl = node.querySelector('img[src^="blob:"]');
    const vidEl = node.querySelector('video, [data-testid="video-pip"], [data-icon="media-play"]');
    const audEl = node.querySelector('audio, [data-testid="audio-play"], [data-icon="audio-play"]');

    const preMetaEl = node.querySelector('[data-pre-plain-text]');
    const preMeta = preMetaEl ? String(preMetaEl.getAttribute('data-pre-plain-text') || '').trim() : '';
    const isOut = node.classList.contains('message-out') || Boolean(node.closest('.message-out'));
    const dblEl = node.querySelector('[data-testid="msg-dblcheck"], [data-icon="msg-dblcheck"]');
    const sglEl = node.querySelector('[data-testid="msg-check"], [data-icon="msg-check"]');
    const msgStatus = isOut
      ? (dblEl ? (/53bdeb|blue|read|قراءة/i.test(String(dblEl.getAttribute('aria-label') || '') + String(dblEl.style?.color || '')) ? 'read' : 'delivered') : (sglEl ? 'sent' : 'delivered'))
      : '';

    const authorEl = node.querySelector('[data-testid="author"], span[dir="auto"][role="button"]');
    const senderMatch = preMeta.match(/\]\s*([^:\]]{1,80}):\s*$/);
    let msgSender = String(senderMatch ? senderMatch[1] : (authorEl ? authorEl.textContent : '')).trim();
    let msgColor = extractWaSenderColor(node);
    if (!isOut) {
      if (msgSender) {
        lastInSender = msgSender;
        if (msgColor) lastInColor = msgColor;
      } else if (lastInSender) {
        msgSender = lastInSender;
        if (!msgColor && lastInColor) msgColor = lastInColor;
      }
    } else {
      msgSender = 'أنت';
      msgColor = '';
    }

    const timeMetaEl = node.querySelector('[data-testid="msg-meta"] span, [data-testid="msg-meta"]');
    const visibleTime = timeMetaEl ? String(timeMetaEl.innerText || '').trim().split('\n')[0].trim() : '';
    const isoTs = parseWaPreMetaTimestamp(preMeta, visibleTime, currentDateDivider);

    const quoteEl = node.querySelector('[data-testid="quoted-message"]');
    const quotedSender = quoteEl ? String(quoteEl.querySelector('[data-testid="author"], span[dir="auto"]')?.textContent || '').trim().slice(0, 80) : '';
    let quotedText = quoteEl ? String(quoteEl.innerText || '').trim() : '';
    if (quotedSender && quotedText.startsWith(quotedSender)) {
      quotedText = quotedText.slice(quotedSender.length).trim();
    }
    quotedText = quotedText.slice(0, 300);

    const msgId = String(node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id') || '').slice(0, 120);

    const attachments = [];
    const seenAtt = new Set();
    let docName = '';
    if (docEl) {
      const cand = [docEl.getAttribute('title'), docEl.getAttribute('aria-label'), node.innerText].filter(Boolean).join(' ');
      const dm = cand.match(fileNameRe);
      docName = dm ? dm[1].trim() : 'ملف مرفق';
      const isPdf = /\.pdf$/i.test(docName);
      if (!seenAtt.has(docName.toLowerCase())) {
        seenAtt.add(docName.toLowerCase());
        attachments.push({ name: docName.slice(0, 140), url: '', kind: isPdf ? 'pdf' : 'document' });
      }
    }
    if (imgEl && !seenAtt.has('__img')) {
      seenAtt.add('__img');
      attachments.push({ name: 'صورة مرفقة', url: '', kind: 'image' });
    }
    if (vidEl && !seenAtt.has('__vid')) {
      seenAtt.add('__vid');
      attachments.push({ name: 'فيديو مرفق', url: '', kind: 'video' });
    }
    if (audEl && !seenAtt.has('__aud')) {
      seenAtt.add('__aud');
      attachments.push({ name: 'رسالة صوتية', url: '', kind: 'audio' });
    }
    const links = [];
    node.querySelectorAll('a[href]').forEach((a) => {
      const href = String(a.href || '').trim();
      if (!href.startsWith('https://')) return;
      links.push(href);
      if (!seenAtt.has(href)) {
        seenAtt.add(href);
        const lbl = String(a.getAttribute('title') || a.textContent || href).replace(/\s+/g, ' ').trim().slice(0, 120);
        attachments.push({ name: lbl || href, url: href, kind: 'link' });
      }
    });

    const displayBody = rawBody || (docName ? ('ملف مرفق: ' + docName) : (imgEl ? 'صورة مرفقة' : (vidEl ? 'فيديو مرفق' : (audEl ? 'رسالة صوتية' : ''))));
    if (!displayBody && !attachments.length) continue;

    const dedupKey = waBuildDedupKey(activeGroup, msgSender, isoTs || preMeta || visibleTime, displayBody.slice(0, 140));
    const uniqueMapKey = msgId ? ('wa:' + msgId) : dedupKey;

    results.push({
      uniqueMapKey,
      dedupKey,
      externalMessageId: msgId ? ('wa:' + msgId) : '',
      direction: isOut ? 'out' : 'in',
      status: msgStatus,
      sender: msgSender,
      senderColor: msgColor,
      preMeta,
      timestamp: isoTs,
      dateDivider: currentDateDivider,
      text: displayBody.slice(0, 2500),
      quotedSender,
      quotedText,
      attachments: attachments.slice(0, 8),
      links: Array.from(new Set(links)).slice(0, 6),
      docName,
      blobDocHref: includeMediaBlobs ? (node.querySelector('a[href^="blob:"]')?.href || '') : '',
      blobImgSrc: includeMediaBlobs && imgEl ? String(imgEl.src || '') : '',
    });
  }
  return results;
}

async function captureFullWhatsAppGroupChat({ scrollUp = false, maxScrollSteps = 6, includeMediaBlobs = true, onProgress } = {}) {
  const meta = getActiveWaGroupMeta();
  if (!meta.activeGroup) {
    return { ok: false, error: 'افتح جروب واتساب أولاً ثم أعد المحاولة.' };
  }

  const orderedEntries = [];
  const byKey = new Map();

  const mergePass = (batch, prepend = false) => {
    const newlyFound = [];
    for (const entry of batch) {
      if (byKey.has(entry.uniqueMapKey)) {
        const prev = byKey.get(entry.uniqueMapKey);
        if (!prev.dateDivider && entry.dateDivider) prev.dateDivider = entry.dateDivider;
        if (!prev.senderColor && entry.senderColor) prev.senderColor = entry.senderColor;
        continue;
      }
      byKey.set(entry.uniqueMapKey, entry);
      newlyFound.push(entry);
    }
    if (newlyFound.length) {
      if (prepend) orderedEntries.unshift(...newlyFound);
      else orderedEntries.push(...newlyFound);
    }
    return newlyFound.length;
  };

  mergePass(extractVisibleWaSnapshot(meta.activeGroup, includeMediaBlobs), false);

  if (scrollUp) {
    const scroller = findWaMessageScroller();
    if (scroller && scroller.scrollHeight > scroller.clientHeight + 60) {
      const origTop = scroller.scrollTop;
      const stepPx = Math.max(320, Math.round(scroller.clientHeight * 0.8));
      let stableSteps = 0;
      let prevCount = orderedEntries.length;
      const steps = Math.max(1, Math.min(12, Number(maxScrollSteps) || 6));

      for (let i = 0; i < steps; i++) {
        if (typeof onProgress === 'function') {
          onProgress('مراجعة الرسائل الأقدم (' + (i + 1) + '/' + steps + ') · ' + orderedEntries.length + ' رسالة...');
        }
        const nextTop = Math.max(0, scroller.scrollTop - stepPx);
        const moved = Math.abs(scroller.scrollTop - nextTop) >= 12;
        if (!moved) break;
        try { scroller.scrollTo({ top: nextTop, behavior: 'smooth' }); } catch { scroller.scrollTop = nextTop; }
        await waitWaDomSettle(scroller, 520, 1300);
        mergePass(extractVisibleWaSnapshot(meta.activeGroup, false), true);
        if (orderedEntries.length === prevCount) {
          stableSteps++;
          if (stableSteps >= 2) break;
        } else {
          stableSteps = 0;
        }
        prevCount = orderedEntries.length;
        if (scroller.scrollTop <= 5) break;
      }
      try { scroller.scrollTo({ top: origTop, behavior: 'instant' }); } catch { scroller.scrollTop = origTop; }
    }
  }

  const chatMessages = [];
  const items = [];
  let mediaLeft = includeMediaBlobs ? 4 : 0;

  for (const m of orderedEntries.slice(-200)) {
    chatMessages.push({
      dedupKey: m.dedupKey,
      externalMessageId: m.externalMessageId,
      direction: m.direction,
      status: m.status,
      sender: m.sender,
      senderColor: m.senderColor,
      preMeta: m.preMeta,
      timestamp: m.timestamp,
      dateDivider: m.dateDivider,
      text: m.text,
      quotedSender: m.quotedSender,
      quotedText: m.quotedText,
      attachments: m.attachments,
    });

    if (m.text.length < 8 && !m.attachments.length) continue;

    const mediaFiles = [];
    if (includeMediaBlobs && mediaLeft > 0 && m.docName && m.blobDocHref) {
      mediaLeft--;
      const pv = await waBlobToB64(m.blobDocHref);
      if (pv) mediaFiles.push({ name: m.docName, base64Data: pv.b64, mimeType: pv.mime });
    } else if (includeMediaBlobs && mediaLeft > 0 && m.blobImgSrc) {
      mediaLeft--;
      const pv = await waBlobToB64(m.blobImgSrc);
      if (pv) {
        const ext = pv.mime.includes('png') ? '.png' : '.jpg';
        const shortTitle = (m.text.split('\n')[0] || 'صورة واتساب').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 48) || 'صورة واتساب';
        mediaFiles.push({ name: shortTitle + ext, base64Data: pv.b64, mimeType: pv.mime });
      }
    }

    items.push({
      dedupKey: m.dedupKey,
      externalMessageId: m.externalMessageId,
      sourceName: meta.activeGroup,
      courseGuess: meta.activeGroup,
      sender: m.sender,
      timestamp: m.timestamp,
      rawText: (m.preMeta ? '[Posted: ' + m.preMeta + '] ' + m.text : m.text).slice(0, 2500),
      attachmentUrls: m.links,
      attachments: m.attachments,
      mediaFiles,
    });
  }

  return {
    ok: true,
    activeGroup: meta.activeGroup,
    groupSubtitle: meta.groupSubtitle,
    membersCount: meta.membersCount,
    totalScanned: chatMessages.length,
    chatMessages,
    items,
  };
}

function sendManualWaGroupSync(scrollUp = false, onProgress = null) {
  return new Promise(async (resolve) => {
    try {
      const captured = await captureFullWhatsAppGroupChat({ scrollUp, maxScrollSteps: 6, includeMediaBlobs: true, onProgress });
      if (!captured.ok) {
        resolve(captured);
        return;
      }
      if (!captured.chatMessages.length) {
        resolve({ ok: false, error: 'لم تُرصد رسائل في الجروب المفتوح حالياً.' });
        return;
      }
      if (typeof onProgress === 'function') {
        onProgress('إرسال ' + captured.chatMessages.length + ' رسالة إلى مسار...');
      }
      safeWaSend({
        type: 'MASAR_PUSH_SYNC',
        sourceType: 'whatsapp',
        manualGroupSync: true,
        sourceName: captured.activeGroup,
        activeCourse: captured.activeGroup,
        confirmedCoursesOnly: true,
        courses: [],
        items: captured.items,
        chatMessages: captured.chatMessages,
        groupSubtitle: captured.groupSubtitle,
        membersCount: captured.membersCount,
        force: false,
      }, (resp) => {
        if (!resp || !resp.ok) {
          resolve({ ok: false, error: (resp && resp.error) || 'تعذر الاتصال بمسار — تأكد من تشغيل التطبيق.' });
          return;
        }
        if (resp.skipped) {
          resolve({ ok: false, error: 'تم تخطي الجروب — أضف اسم الجروب في إعدادات الإضافة أو أعد المحاولة.' });
          return;
        }
        resolve({
          ok: true,
          groupName: captured.activeGroup,
          totalScanned: captured.totalScanned,
          chatAddedCount: Number(resp.chatAddedCount || 0),
          chatDuplicateCount: Number(resp.chatDuplicateCount || 0),
          addedCount: Number(resp.addedCount || 0),
          updatedCount: Number(resp.updatedCount || 0),
          duplicateCount: Number(resp.duplicateCount || 0),
        });
      });
    } catch (err) {
      resolve({ ok: false, error: String((err && err.message) || err || 'خطأ غير متوقع') });
    }
  });
}

let waFloatingSyncing = false;
function ensureWaFloatingSyncBar() {
  const mainEl = document.querySelector('#main');
  const { activeGroup } = getActiveWaGroupMeta();
  let bar = document.getElementById('masarWaFloatingBar');

  if (!mainEl || !activeGroup) {
    if (bar) bar.style.display = 'none';
    return;
  }

  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'masarWaFloatingBar';
    bar.setAttribute('dir', 'rtl');
    bar.style.cssText = [
      'position:fixed',
      'top:66px',
      'left:22px',
      'z-index:9999',
      'display:flex',
      'align-items:center',
      'gap:7px',
      'padding:6px 10px',
      'border-radius:12px',
      'background:rgba(15, 22, 34, 0.92)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(89, 218, 186, 0.35)',
      'box-shadow:0 8px 24px rgba(0,0,0,0.32)',
      'font-family:"Segoe UI", Tahoma, sans-serif',
      'font-size:11.5px',
      'color:#eef4ff',
    ].join(';');

    const syncBtn = document.createElement('button');
    syncBtn.id = 'masarWaSyncBtn';
    syncBtn.type = 'button';
    syncBtn.setAttribute('aria-label', 'Sync Current Group to Masar');
    syncBtn.title = 'مزامنة رسائل ومواعيد الجروب الحالي إلى مسار (Sync Current Group to Masar)';
    syncBtn.textContent = 'مزامنة الجروب الحالي';
    syncBtn.style.cssText = [
      'padding:5px 11px',
      'border-radius:8px',
      'border:0',
      'background:#197a5a',
      'color:#fff',
      'font-weight:700',
      'font-size:11.5px',
      'cursor:pointer',
      'white-space:nowrap',
    ].join(';');

    const scrollLabel = document.createElement('label');
    scrollLabel.title = 'سحب الرسائل الأقدم تدريجياً قبل الإرسال';
    scrollLabel.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:10.8px;color:#b8c7e0;cursor:pointer;user-select:none;white-space:nowrap;';
    const scrollCb = document.createElement('input');
    scrollCb.id = 'masarWaScrollUpCb';
    scrollCb.type = 'checkbox';
    scrollCb.style.cssText = 'accent-color:#59daba;width:13px;height:13px;cursor:pointer;';
    scrollLabel.appendChild(scrollCb);
    scrollLabel.appendChild(document.createTextNode('سحب الأقدم'));

    const statusBadge = document.createElement('span');
    statusBadge.id = 'masarWaSyncStatus';
    statusBadge.style.cssText = 'display:none;font-size:10.8px;color:#7de6c3;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

    syncBtn.addEventListener('click', async (ev) => {
      if (!ev || !ev.isTrusted) return;
      if (waFloatingSyncing) return;
      waFloatingSyncing = true;
      syncBtn.disabled = true;
      syncBtn.style.opacity = '0.65';
      syncBtn.textContent = 'جاري المزامنة...';
      statusBadge.style.display = 'inline';
      statusBadge.style.color = '#a4afff';
      statusBadge.textContent = 'قراءة رسائل الجروب...';

      const res = await sendManualWaGroupSync(Boolean(scrollCb.checked), (msg) => {
        statusBadge.textContent = msg;
      });

      waFloatingSyncing = false;
      syncBtn.disabled = false;
      syncBtn.style.opacity = '1';
      syncBtn.textContent = 'مزامنة الجروب الحالي';

      if (res && res.ok) {
        statusBadge.style.color = '#7de6c3';
        statusBadge.textContent =
          'تمت مزامنة ' + res.chatAddedCount + ' رسالة جديدة · تخطي ' + res.chatDuplicateCount + ' مكررة' +
          (res.addedCount ? (' · +' + res.addedCount + ' موعد/مهمة') : '');
      } else {
        statusBadge.style.color = '#ff98a1';
        statusBadge.textContent = (res && res.error) ? res.error : 'تعذر الاتصال بمسار';
      }
      statusBadge.title = statusBadge.textContent;
    });

    bar.appendChild(syncBtn);
    bar.appendChild(scrollLabel);
    bar.appendChild(statusBadge);
    document.body.appendChild(bar);
  }
  bar.style.display = 'flex';
}

function injectWaClipButtons(activeGroup, hasAdminCatalog) {
  if (!activeGroup) return;
  const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|png|jpe?g|mp4))/i;
  document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out').forEach((node) => {
    const rawBody = (node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]')?.innerText || node.innerText || '').trim();
    const docEl = node.querySelector('[data-testid="document-thumb"], [title*=".pdf" i], [title*=".doc" i], [title*=".ppt" i]');
    if (rawBody.length < 12 && !docEl) return;

    if (!node.dataset.masarWaBound) {
      node.dataset.masarWaBound = '1';
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = '+ مسار';
      b.style.cssText = 'margin:2px 4px;padding:1px 7px;border-radius:999px;border:1px solid #205745;background:#112922;color:#7de6c3;font-size:10px;font-weight:700;cursor:pointer;';
      b.addEventListener('click', (ev) => {
        if (!ev || !ev.isTrusted) return;
        ev.stopPropagation();
        b.disabled = true;
        const preMeta = String(node.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '').trim();
        const msgId = String(node.getAttribute('data-id') || '').slice(0, 120);
        const senderMatch = preMeta.match(/\]\s*([^:\]]{1,80}):\s*$/);
        const sender = senderMatch ? senderMatch[1].trim() : '';
        const ts = parseWaPreMetaTimestamp(preMeta, '');
        safeWaSend({
          type: 'MASAR_PUSH_SYNC',
          sourceType: 'whatsapp',
          manualGroupSync: true,
          sourceName: activeGroup,
          activeCourse: activeGroup,
          confirmedCoursesOnly: true,
          courses: [],
          items: [{
            dedupKey: waBuildDedupKey(activeGroup, sender, ts || preMeta, rawBody.slice(0, 140)),
            externalMessageId: msgId ? ('wa:' + msgId) : '',
            sourceName: activeGroup,
            courseGuess: activeGroup,
            sender,
            timestamp: ts,
            rawText: (preMeta ? '[Posted: ' + preMeta + '] ' : '') + rawBody.slice(0, 2500),
            manualClip: true,
          }],
          force: true,
        }, (resp) => {
          b.disabled = false;
          b.textContent = (resp && resp.ok) ? '✓' : '+ مسار';
        });
      });
      node.appendChild(b);
    }

    if (hasAdminCatalog && !node.dataset.masarWaCatalogBound) {
      node.dataset.masarWaCatalogBound = '1';
      const cb = document.createElement('button');
      cb.type = 'button';
      cb.textContent = '+ كتالوج';
      cb.title = 'نشر هذه الرسالة أو الملف مباشرة في كتالوج الطلاب المركزي (Admin)';
      cb.style.cssText = 'margin:2px 4px;padding:1px 7px;border-radius:999px;border:1px solid #49549c;background:#202748;color:#d2d9ff;font-size:10px;font-weight:700;cursor:pointer;';
      cb.addEventListener('click', async (ev) => {
        if (!ev || !ev.isTrusted) return;
        ev.stopPropagation();
        cb.disabled = true;
        cb.textContent = '...';
        let fileName = '';
        let base64Data = '';
        let mimeType = 'application/pdf';
        let fileUrl = '';
        if (docEl) {
          const dm = [docEl.getAttribute('title'), docEl.getAttribute('aria-label'), node.innerText].filter(Boolean).join(' ').match(fileNameRe);
          if (dm) fileName = dm[1].trim();
          const blobAnchor = node.querySelector('a[href^="blob:"]');
          if (blobAnchor && blobAnchor.href) {
            const pv = await waBlobToB64(blobAnchor.href);
            if (pv) {
              base64Data = pv.b64;
              mimeType = pv.mime;
              if (!fileName) fileName = pv.isPdfMagic ? ('whatsapp_' + Date.now() + '.pdf') : ('whatsapp_' + Date.now() + '.jpg');
            }
          }
        }
        if (!fileUrl) {
          const extLink = node.querySelector('a[href^="https://"]');
          if (extLink && extLink.href) fileUrl = extLink.href;
        }
        const firstLine = (rawBody.split('\n')[0] || '').trim();
        const title = (fileName ? fileName.replace(/\.[^.]+$/, '') : firstLine).slice(0, 140) || ('تنبيه — ' + activeGroup);
        safeWaSend({
          type: 'MASAR_WA_PUBLISH_TO_CATALOG',
          groupName: activeGroup,
          courseName: activeGroup,
          title,
          notes: rawBody.slice(0, 1000),
          fileName,
          fileUrl,
          mimeType,
          base64Data,
        }, (resp) => {
          cb.disabled = false;
          if (resp && resp.ok) {
            cb.textContent = '✓ في الكتالوج';
            cb.style.background = '#112922';
            cb.style.borderColor = '#205745';
            cb.style.color = '#7de6c3';
          } else {
            cb.textContent = '+ كتالوج';
            cb.title = (resp && resp.error) ? resp.error : 'تعذر النشر للكتالوج';
          }
        });
      });
      node.appendChild(cb);
    }
  });
}

const capturedWaBlobs = new Set();
const inFlightWaBlobs = new Set();
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== 'https://web.whatsapp.com' || !e.data || !e.data.__masarWaBlob || !e.data.blobUrl) return;
  const blobUrl = String(e.data.blobUrl);
  if (!blobUrl.startsWith('blob:https://web.whatsapp.com/')) return;
  if (capturedWaBlobs.has(blobUrl) || inFlightWaBlobs.has(blobUrl)) return;
  inFlightWaBlobs.add(blobUrl);
  safeWaSend({ type: 'MASAR_GET_CONFIG' }, async (cfg) => {
    try {
      if (!cfg || !cfg.autoSync) { inFlightWaBlobs.delete(blobUrl); return; }
      const { activeGroup } = getActiveWaGroupMeta();
      const localGroups = (cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
      const allowed = Array.from(new Set([...localGroups, ...(cfg.remoteWaGroups || [])])).map((g) => g.toLowerCase()).filter(Boolean);
      if (!activeGroup || allowed.length === 0 || !allowed.some((g) => activeGroup.toLowerCase().includes(g))) {
        inFlightWaBlobs.delete(blobUrl); return;
      }

      const pv = await waBlobToB64(blobUrl);
      if (!pv || (e.data.mime === 'application/octet-stream' && !pv.isPdfMagic)) {
        inFlightWaBlobs.delete(blobUrl); return;
      }
      let fname = String(e.data.name || '').trim();
      if (!fname) {
        const pdfRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.pdf)/gi;
        const nodes = Array.from(document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out')).slice(-40);
        for (let i = nodes.length - 1; i >= 0; i--) {
          const m = String(nodes[i].innerText || '').match(pdfRe);
          if (m && m.length) { fname = m[m.length - 1].trim(); break; }
        }
        if (!fname) fname = pv.isPdfMagic ? ('ملف_واتساب_' + Date.now() + '.pdf') : ('صورة_واتساب_' + Date.now() + '.jpg');
      }
      const parent = findWaParentCaption(fname);
      if (pv.isPdfMagic) {
        safeWaSend({
          type: 'MASAR_UPLOAD_PDF',
          fileName: fname,
          courseName: activeGroup,
          sourceType: 'whatsapp',
          caption: parent.caption || '',
          base64Data: pv.b64,
        }, (resp) => {
          inFlightWaBlobs.delete(blobUrl);
          if (resp && resp.ok) capturedWaBlobs.add(blobUrl);
        });
      } else {
        safeWaSend({
          type: 'MASAR_PUSH_SYNC',
          sourceType: 'whatsapp',
          sourceName: activeGroup,
          activeCourse: activeGroup,
          confirmedCoursesOnly: true,
          courses: [],
          items: [{
            externalMessageId: parent.msgId ? ('wa:' + parent.msgId) : '',
            sourceName: activeGroup,
            courseGuess: activeGroup,
            rawText: (parent.preMeta ? '[Posted: ' + parent.preMeta + '] ' : '') + (parent.caption || ('ملف من واتساب: ' + fname)),
            attachmentUrls: [],
            mediaFiles: [{ name: fname, base64Data: pv.b64, mimeType: pv.mime }],
          }],
          force: true,
        }, (resp) => {
          inFlightWaBlobs.delete(blobUrl);
          if (resp && resp.ok) capturedWaBlobs.add(blobUrl);
        });
      }
    } catch {
      inFlightWaBlobs.delete(blobUrl);
    }
  });
});

let waLastSig = '';

async function scanWaAuto(allowedGroups, hasAdminCatalog = false) {
  const { activeGroup } = getActiveWaGroupMeta();
  const allowed = (allowedGroups || []).map((g) => String(g).toLowerCase()).filter(Boolean);
  if (!activeGroup || allowed.length === 0) return { activeGroup: '', items: [], chatMessages: [] };
  if (!allowed.some((g) => activeGroup.toLowerCase().includes(g))) return { activeGroup: '', items: [], chatMessages: [] };
  injectWaClipButtons(activeGroup, hasAdminCatalog);
  // Skip the heavy capture and upload when no message or attachment changed
  const sig = activeGroup + '|' + extractVisibleWaSnapshot(activeGroup, false).map((m) => m.uniqueMapKey + ':' + m.attachments.length).join(',');
  if (sig === waLastSig) return { activeGroup: '', items: [], chatMessages: [] };
  const captured = await captureFullWhatsAppGroupChat({ scrollUp: false, includeMediaBlobs: true });
  if (!captured.ok) return { activeGroup: '', items: [], chatMessages: [] };
  return { ...captured, sig };
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'MASAR_WA_SYNC_CURRENT_GROUP') {
      const popupUrl = chrome.runtime.getURL('popup.html');
      const okSender = Boolean(
        sender && sender.id === chrome.runtime.id && !sender.tab &&
        typeof sender.url === 'string' && sender.url.startsWith(popupUrl)
      );
      if (!okSender) {
        sendResponse({ ok: false, error: 'مصدر غير مصرح به.' });
        return false;
      }
      sendManualWaGroupSync(Boolean(msg.scrollUp)).then((res) => sendResponse(res));
      return true;
    }
  });
}

let waTimer = null;
let waFirstQueuedAt = 0;
function safeWaSend(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
      if (typeof cb === 'function') cb({ ok: false, error: 'أعد تحميل صفحة WhatsApp Web (F5) بعد تحديث الإضافة.' });
      return;
    }
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) {
        if (typeof cb === 'function') cb({ ok: false, error: chrome.runtime.lastError.message || 'تعذر الاتصال بخلفية الإضافة.' });
        return;
      }
      if (typeof cb === 'function') cb(resp);
    });
  } catch (err) {
    if (typeof cb === 'function') cb({ ok: false, error: String((err && err.message) || err || 'خطأ في الإرسال.') });
  }
}

function runWaAutoSyncNow() {
  waTimer = null;
  waFirstQueuedAt = 0;
  ensureWaFloatingSyncBar();
  if (document.hidden) return;
  safeWaSend({ type: 'MASAR_GET_CONFIG' }, async (cfg) => {
    if (!cfg || !cfg.autoSync) return;
    const localGroups = (cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const mergedGroups = Array.from(new Set([...localGroups, ...(cfg.remoteWaGroups || [])]));
    const result = await scanWaAuto(mergedGroups, Boolean(cfg.hasAdminPasscode));
    if (result.items.length > 0 || (result.chatMessages && result.chatMessages.length > 0)) {
      safeWaSend({
        type: 'MASAR_PUSH_SYNC', sourceType: 'whatsapp', sourceName: result.activeGroup,
        activeCourse: result.activeGroup, confirmedCoursesOnly: true, courses: [],
        items: result.items, chatMessages: result.chatMessages || [],
        groupSubtitle: result.groupSubtitle || '', membersCount: result.membersCount || 0, force: false,
      }, (resp) => { if (resp && resp.ok) waLastSig = result.sig; });
    }
  });
}

function scheduleWaAutoSync() {
  ensureWaFloatingSyncBar();
  if (document.hidden) return;
  const now = Date.now();
  if (!waFirstQueuedAt) waFirstQueuedAt = now;
  const elapsed = now - waFirstQueuedAt;
  // Max-wait cap (6s): prevent busy college WhatsApp groups from endlessly starving auto-sync
  if (elapsed >= 6000) {
    if (waTimer) clearTimeout(waTimer);
    waTimer = setTimeout(runWaAutoSyncNow, 250);
    return;
  }
  if (waTimer) clearTimeout(waTimer);
  waTimer = setTimeout(runWaAutoSyncNow, 4000);
}

scheduleWaAutoSync();
const waObserver = new MutationObserver(() => scheduleWaAutoSync());
if (document.body) waObserver.observe(document.body, { childList: true, subtree: true });
"""

    teams_scanners_js = r"""// Shared in-page scanner functions injected into Teams, SharePoint & WhatsApp tabs
// Loaded by background.js (importScripts) and popup.html (<script>).

async function inlineFrameScanner(allowedGroups) {
  const host = location.hostname.toLowerCase();
  if (host.includes('sharepoint.com') || host.includes('sharepoint-df.com')) {
    return { sourceType: 'teams', sourceName: '', activeCourse: '', channelUrl: '', courses: [], items: [], pageText: '', links: [], note: '' };
  }
  const isWhatsApp = host.includes('whatsapp.com');
  const courses = new Set();
  const items = [];
  const links = new Set();

  if (isWhatsApp) {
    const headerEl = document.querySelector('header [dir="auto"], header span[title]');
    const activeGroup = (headerEl ? (headerEl.getAttribute('title') || headerEl.textContent) : '').trim();
    const allowed = (allowedGroups || []).map((g) => String(g).toLowerCase()).filter(Boolean);
    if (!activeGroup) return { sourceType: 'whatsapp', sourceName: '', activeCourse: '', courses: [], items: [], pageText: '', links: [], note: 'افتح جروب الكلية على WhatsApp Web أولاً.' };
    if (allowed.length > 0 && !allowed.some((g) => activeGroup.toLowerCase().includes(g))) {
      return { sourceType: 'whatsapp', sourceName: activeGroup, activeCourse: activeGroup, courses: [], items: [], pageText: '', links: [], note: 'الجروب "' + activeGroup + '" غير موجود بقائمة الجروبات المسموح بها.' };
    }
    const blobToBase64 = async (blobUrl) => {
      try {
        const r = await fetch(blobUrl);
        if (!r.ok) return null;
        const blob = await r.blob();
        if (!blob || blob.size < 400 || blob.size > 10500000) return null;
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return { b64: btoa(bin), mime: isPdfMagic ? 'application/pdf' : (blob.type || 'image/jpeg') };
      } catch { return null; }
    };
    const mainHdr = document.querySelector('#main header') || document.querySelector('header');
    const headerSpans = mainHdr ? Array.from(mainHdr.querySelectorAll('span[title], [dir="auto"]')) : [];
    const rawWaSub = headerSpans.length > 1 ? String(headerSpans[1].getAttribute('title') || headerSpans[1].textContent || '').trim() : '';
    const membersMatch = rawWaSub.match(/(\d{1,5})\s*(?:members?|participants?|عضو|أعضاء|مشارك)/i);
    const membersCount = membersMatch ? Math.min(100000, parseInt(membersMatch[1], 10)) : (rawWaSub.includes(',') ? rawWaSub.split(',').length : 0);
    const groupSubtitle = membersCount > 0 ? (membersCount + ' عضو') : '';
    const chatMessages = [];
    const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|png|jpe?g|mp4))/i;
    const msgNodes = Array.from(document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out')).slice(-60);
    const chunks = [];
    let mediaCapLeft = 6;
    for (const node of msgNodes) {
      const textEl = node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]');
      const rawBody = (textEl ? textEl.innerText : node.innerText || '').trim();
      const docEl = node.querySelector('[data-testid="document-thumb"], [title*=".pdf" i], [title*=".doc" i], [title*=".xls" i], [title*=".ppt" i]');
      const imgEl = node.querySelector('img[src^="blob:"]');
      const preMetaEl = node.querySelector('[data-pre-plain-text]');
      const preMeta = preMetaEl ? String(preMetaEl.getAttribute('data-pre-plain-text') || '').trim() : '';
      const isOut = node.classList.contains('message-out') || Boolean(node.closest('.message-out'));
      const dblEl = node.querySelector('[data-testid="msg-dblcheck"], [data-icon="msg-dblcheck"]');
      const sglEl = node.querySelector('[data-testid="msg-check"], [data-icon="msg-check"]');
      const msgStatus = isOut ? (dblEl ? (/53bdeb|blue|read|قراءة/i.test(String(dblEl.getAttribute('aria-label') || '') + String(dblEl.style?.color || '')) ? 'read' : 'delivered') : (sglEl ? 'sent' : 'delivered')) : '';
      const authorEl = node.querySelector('[data-testid="author"], span[dir="auto"][role="button"]');
      const senderMatch = preMeta.match(/\]\s*([^:\]]{1,80}):\s*$/);
      const msgSender = (senderMatch ? senderMatch[1] : (authorEl ? authorEl.textContent : '')).trim();
      const quoteEl = node.querySelector('[data-testid="quoted-message"]');
      const quotedSender = quoteEl ? String(quoteEl.querySelector('[data-testid="author"], span')?.textContent || '').trim() : '';
      const quotedText = quoteEl ? String(quoteEl.innerText || '').trim().slice(0, 300) : '';
      const msgId = String(node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id') || '').slice(0, 120);
      if (rawBody || docEl || imgEl) {
        chatMessages.push({
          externalMessageId: msgId ? ('wa:' + msgId) : '',
          direction: isOut ? 'out' : 'in',
          status: msgStatus,
          sender: isOut ? 'أنت' : msgSender,
          preMeta,
          text: (rawBody || (docEl ? 'ملف مرفق' : 'صورة')).slice(0, 2500),
          quotedSender,
          quotedText,
        });
      }
      if ((!rawBody || rawBody.length < 8) && !docEl && !imgEl) continue;
      const mediaFiles = [];
      let docName = '';
      if (docEl) {
        const cand = [docEl.getAttribute('title'), docEl.getAttribute('aria-label'), node.innerText].filter(Boolean).join(' ');
        const dm = cand.match(fileNameRe);
        if (dm) {
          docName = dm[1].trim();
          let docB64 = '';
          let docMime = 'application/pdf';
          const blobAnchor = node.querySelector('a[href^="blob:"]');
          if (blobAnchor && blobAnchor.href && mediaCapLeft > 0) {
            mediaCapLeft--;
            const pvDoc = await blobToBase64(blobAnchor.href);
            if (pvDoc) { docB64 = pvDoc.b64; docMime = pvDoc.mime; }
          }
          mediaFiles.push({ name: docName, base64Data: docB64, mimeType: docMime });
        }
      }
      if (imgEl && imgEl.src && mediaCapLeft > 0) {
        mediaCapLeft--;
        const pv = await blobToBase64(imgEl.src);
        if (pv) {
          const ext = pv.mime.includes('png') ? '.png' : '.jpg';
          const shortTitle = (rawBody.split('\n')[0] || 'صورة واتساب').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 48) || 'صورة واتساب';
          mediaFiles.push({ name: shortTitle + ext, base64Data: pv.b64, mimeType: pv.mime });
        }
      }
      const combinedBody = rawBody || (docName ? ('ملف من واتساب: ' + docName) : 'صورة مهمة من جروب واتساب');
      const rawText = preMeta ? '[Posted: ' + preMeta + '] ' + combinedBody : combinedBody;
      chunks.push(rawText);
      const msgLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
        url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      })).filter((m) => m.url.startsWith('https://'));
      const msgLinks = Array.from(new Set(msgLinkMeta.map((m) => m.url)));
      msgLinks.forEach((l) => links.add(l));
      items.push({
        sourceName: activeGroup, courseGuess: activeGroup, rawText: rawText.slice(0, 3000),
        attachmentUrls: msgLinks.slice(0, 6), attachmentMeta: msgLinkMeta.slice(0, 6), mediaFiles,
      });
    }
    return { sourceType: 'whatsapp', sourceName: activeGroup, activeCourse: activeGroup, courses: [], items, chatMessages, groupSubtitle, membersCount, pageText: chunks.join('\n---\n').slice(0, 12000), links: Array.from(links).slice(0, 30), note: '' };
  }

  const ignoreRe = /^(general|posts|files|shared|assignments|grades|class notebook|classwork|reflect|home page|activity|chat|teams|all teams|calendar|calls|apps|help|more|upcoming|past due|completed|assigned|returned|drafts|search|filter|all classes|load previous|your teams|classes|hidden teams|channels|main channels|pinned|recent|new post|start a post|reply|see more|microsoft teams|عامة|المنشورات|الملفات|المشتركة|الواجبات|الدرجات|النشاط|الدردشة|الفرق|جميع الفرق|التقويم|المكالمات|المعيّنة|المكتملة|المتأخرة|الفرق الخاصة بك|الفرق المخفية|منشور جديد)$/i;
  const cleanLabel = (raw) => String(raw || '').trim().replace(/\s+/g, ' ');

  let activeCourse = '';
  const headerSelectors = [
    '[data-tid="channel-header-team-name"]',
    '[data-tid="team-channel-header"] [dir="auto"]',
    '[data-tid="team-header-title"]',
    '[data-tid="channel-header-title"]',
    '[data-tid*="team-header"] [title]',
    '[data-tid*="team-name-text"]',
    '[data-tid*="channel-header"] h1',
    '[data-tid*="channel-header"] h2',
  ];
  for (const sel of headerSelectors) {
    const el = document.querySelector(sel);
    const txt = cleanLabel(el ? (el.getAttribute('title') || el.textContent) : '');
    if (txt.length >= 3 && txt.length <= 100 && !ignoreRe.test(txt)) { activeCourse = txt; break; }
  }
  if (!activeCourse && document.title) {
    const parts = document.title.split('|').map(cleanLabel).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
    if (parts.length > 0) activeCourse = parts[parts.length - 1];
  }

  const courseSelectors = ['[data-tid="team-name-text"]', '[data-tid="team-name"]', '[data-tid*="team-name"]', '[data-tid="channel-list-team-header-title"]', '[data-tid*="team-header"] [title]', '[data-tid*="team-card"] [dir="auto"]', '[data-tid*="team-card"] span', '[data-tid*="team-card"]', '[data-tid="class-name"]', '[data-test*="class-name"]', '[role="treeitem"][aria-level="1"] [dir="auto"]', '[role="treeitem"][aria-level="1"] span', '[class*="fui-TreeItem"] [dir="auto"]'];
  document.querySelectorAll(courseSelectors.join(',')).forEach((el) => {
    const txt = cleanLabel(el.getAttribute('title') || el.textContent);
    if (txt.length >= 3 && txt.length <= 95 && !ignoreRe.test(txt) && !/^\d+$/.test(txt) && !/^\d+\s*(unread|new|members|channels)/i.test(txt)) {
      courses.add(txt);
    }
  });
  if (activeCourse && activeCourse.length >= 3 && !ignoreRe.test(activeCourse)) courses.add(activeCourse);

  const seen = new Set();
  const postSelectors = ['[data-tid="channel-pane-message"]', '[data-tid="post-message-container"]', '[data-tid="chat-pane-message"]', '[data-tid*="channel-message"]', '[data-tid="message-body"]', '[role="listitem"][data-tid*="message"]', '[data-tid="control-message-renderer"]', '[data-tid*="assignment"]', '[data-test*="assignment"]', '[data-tid*="submission"]', '[class*="assignment-card"]', 'article'];
  const mainPane = document.querySelector('[data-tid="message-pane-list-viewport"]') || document.querySelector('[data-tid="channel-pane-viewport"]') || document.querySelector('[role="main"]') || document.body;
  const academicRe = /due|deadline|assign|hw|homework|project|report|lab|sheet|task|presentation|exam|quiz|midterm|final|submit|submission|upload|form|pdf|doc|ppt|xls|mp4|zip|points|grade|grades|marks|scores|results|turned in|handed in|lecture|\blec\b|slides|recording|video|section|\bsec\b|material|notes|summary|chapter|موعد|تسليم|واجب|تكليف|اسايمنت|أساينمنت|ريبورت|تقرير|بروجكت|مشروع|لاب|برزنتيشن|امتحان|كويز|ميدتيرم|فاينال|شيت|درجة|درجات|نتائج|نتيجة|تم التسليم|مطلوب|مرفق|لينك|رابط|نزل|محاضرة|محاضرات|سكشن|سلايدز|فيديو|ريكورد|تسجيل|ماتيريال|ملخص|ملف|شابتر/i;
  const fileCardSel = '[data-tid*="attachment"], [data-tid*="file-card"], [data-tid*="file-attachment"], [data-tid*="file-preview"], [aria-label*=".pdf" i], [aria-label*=".doc" i], [aria-label*=".ppt" i], [aria-label*=".xls" i], [aria-label*=".mp4" i], [aria-label*=".zip" i], [title*=".pdf" i], [title*=".doc" i], [title*=".ppt" i], [title*=".mp4" i]';

  if (mainPane) {
    mainPane.querySelectorAll('button, [role="button"], a').forEach((btn) => {
      const lbl = cleanLabel(btn.textContent || btn.getAttribute('aria-label') || '');
      if (/^(see more|show more|عرض المزيد|رؤية المزيد)$/i.test(lbl)) { try { btn.click(); } catch {} }
    });
    const extractPostTimestamp = (node) => {
      const container = node.closest('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="channel-message"], article, [role="listitem"]') || node;
      const timeEl = container.querySelector('time[datetime]') || container.querySelector('time') || container.querySelector('[data-tid="message-timestamp"], [data-tid*="timestamp"], [aria-label*="202"]');
      if (timeEl) {
        const dt = timeEl.getAttribute('datetime') || timeEl.getAttribute('title') || timeEl.getAttribute('aria-label') || cleanLabel(timeEl.textContent);
        if (dt && dt.length >= 3) return dt.slice(0, 60);
      }
      return '';
    };
    const postSelectorStr = postSelectors.join(',');
    mainPane.querySelectorAll(postSelectorStr).forEach((node) => {
      if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
      if (node.parentElement && node.parentElement.closest(postSelectorStr)) return;
      const text = (node.innerText || '').replace(/(?:\+|✓ في) مسار/g, '').trim();
      if (!text || text.length < 15 || text.length > 3500 || seen.has(text)) return;
      const hasFileCard = Boolean(node.querySelector(fileCardSel));
      if (!academicRe.test(text) && !hasFileCard && !node.querySelector('a[href*="sharepoint"], a[href*="onedrive"], a[href*=".pdf"], a[href*="drive.google"]')) return;
      seen.add(text);
      const postLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
        url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      })).filter((m) => m.url.startsWith('https://') && !m.url.startsWith('https://teams.microsoft.com/#'));
      const seenCardNames = new Set(postLinkMeta.map((m) => m.name.toLowerCase()));
      node.querySelectorAll(fileCardSel).forEach((el) => {
        if (el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
        const fileNameReG = /([A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 _().\-]{2,110}?\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|png|jpe?g|txt|java|py|cpp))(?![A-Za-z0-9])/gi;
        const linkEl = el.closest('a[href]') || el.querySelector('a[href]');
        const href = (linkEl && linkEl.href && linkEl.href.startsWith('https://') && linkEl.href !== location.href) ? linkEl.href : '';
        const sources = [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent];
        for (const rawSrc of sources) {
          if (!rawSrc) continue;
          const cand = String(rawSrc).replace(/The message has (?:an|\d+) attachments?\.?\s*/gi, ' ');
          for (const fm of cand.matchAll(fileNameReG)) {
            const fname = cleanLabel(fm[1]);
            if (!fname || seenCardNames.has(fname.toLowerCase())) continue;
            seenCardNames.add(fname.toLowerCase());
            postLinkMeta.push({ url: href, name: fname.slice(0, 140) });
          }
        }
      });
      const postLinks = Array.from(new Set(postLinkMeta.map((m) => m.url).filter((u) => u && u !== location.href)));
      postLinks.forEach((l) => links.add(l));
      const postedAt = extractPostTimestamp(node);
      const authorContainer = node.closest('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="channel-message"], article, [role="listitem"]') || node;
      const authorCandidates = Array.from(authorContainer.querySelectorAll('[data-tid="message-author-name"], [data-tid*="author-name"], [data-tid*="sender-name"]'));
      const authorEl = authorCandidates.find((el) => !el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) || null;
      const author = cleanLabel(authorEl ? (authorEl.getAttribute('title') || authorEl.textContent) : '').slice(0, 120);
      const isAssignmentCard = Boolean(
        (node.matches && node.matches('[data-tid*="assignment"], [data-test*="assignment"], [class*="assignment-card"]'))
        || node.querySelector('[data-tid*="assignment-card"], [data-test*="assignment"]')
      );
      items.push({
        sourceName: activeCourse || '',
        courseGuess: activeCourse || '',
        author,
        isAssignmentCard,
        rawText: (postedAt ? '[Posted: ' + postedAt + ']\n' + text : text).slice(0, 3000),
        attachmentUrls: postLinks.slice(0, 8),
        attachmentMeta: postLinkMeta.slice(0, 10),
        completedHint: /turned in|handed in|completed|تم التسليم|مكتمل/i.test(text),
      });
    });
  }

  return {
    sourceType: 'teams',
    sourceName: activeCourse || '',
    activeCourse,
    channelUrl: location.href,
    courses: Array.from(courses).slice(0, 40),
    items: items.slice(0, 30),
    pageText: ((mainPane && mainPane.innerText) || '').trim().slice(0, 12000),
    links: Array.from(links).slice(0, 30),
    note: '',
  };
}

function clickCourseInTeams(targetCourseName) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  if (!target) return { clicked: false };

  const findGeneralChild = (teamEl) => {
    let cur = teamEl.nextElementSibling;
    while (cur && cur.getAttribute && cur.getAttribute('role') === 'treeitem') {
      const lvl = cur.getAttribute('aria-level');
      if (lvl === '1') break;
      const t = norm(cur.textContent);
      if (t === 'general' || t === 'عامة' || /^general\b/.test(t) || lvl === '2') return cur;
      cur = cur.nextElementSibling;
    }
    const allItems = Array.from(document.querySelectorAll('[role="treeitem"]'));
    const idx = allItems.indexOf(teamEl);
    if (idx >= 0) {
      for (let i = idx + 1; i < allItems.length; i++) {
        const it = allItems[i];
        if (it.getAttribute('aria-level') === '1') break;
        const t = norm(it.textContent);
        if (t === 'general' || t === 'عامة' || /^general\b/.test(t) || it.getAttribute('aria-level') === '2') return it;
      }
    }
    return null;
  };

  const navScopeSelectors = [
    '[data-tid="team-name-text"]',
    '[data-tid="team-name"]',
    '[data-tid*="team-name"]',
    '[data-tid*="team-card"] [dir="auto"]',
    '[data-tid*="team-card"] span',
    '[data-tid*="team-card"]',
    '[data-tid*="class-card"]',
    '[class*="fui-TreeItem"] [dir="auto"]',
    '[role="treeitem"][aria-level="1"] [dir="auto"]',
    '[role="treeitem"][aria-level="1"] span',
    '[data-tid="class-name"]',
    'nav [role="treeitem"] [dir="auto"]',
    'aside [role="treeitem"] [dir="auto"]',
  ];
  const stripEllipsis = (s) => norm(String(s || '').replace(/(\.\.\.|…)+$/g, ''));
  const cStop = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course']);
  const cToks = (s) => stripEllipsis(s).split(/[^a-z0-9\u0600-\u06ff]+/).filter((t) => t.length >= 3 && !cStop.has(t));
  const targetClean = stripEllipsis(targetCourseName);
  const targetToks = cToks(targetCourseName);
  const leafCandidates = Array.from(document.querySelectorAll(navScopeSelectors.join(',')));
  for (const el of leafCandidates) {
    if (!el) continue;
    const isCard = Boolean(el.matches && el.matches('[data-tid*="team-card"], [data-tid*="class-card"]'));
    if (!isCard && el.children.length > 3) continue;
    if (el.closest('[data-tid*="channel-header"], [data-tid="message-pane-list-viewport"], [role="main"] article')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const rawTxt = el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent;
    const txt = stripEllipsis(rawTxt);
    if (!txt) continue;
    const elToks = cToks(rawTxt);
    const tokMatches = targetToks.length > 0 && elToks.length > 0 && (
      (targetToks.length === 1 && elToks.includes(targetToks[0]))
      || targetToks.filter((tk) => elToks.includes(tk)).length >= Math.min(2, targetToks.length)
    );
    const directMatch = txt === targetClean
      || (txt.includes(targetClean) && txt.length <= targetClean.length + 18)
      || (targetClean.includes(txt) && txt.length >= 5 && txt.length >= targetClean.length * 0.45);
    if (directMatch || (tokMatches && txt.length <= 120)) {
      const humanClick = (node) => {
        if (!node) return;
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = node.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
        try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
        try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
        try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
        try { node.focus({ preventScroll: true }); } catch {}
        try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
        try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
        try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
      };
      const treeItem = el.closest('[role="treeitem"]');
      if (treeItem && treeItem.getAttribute('aria-level') === '1') {
        if (treeItem.getAttribute('aria-expanded') === 'true') {
          const gen = findGeneralChild(treeItem);
          if (gen) {
            humanClick(gen);
            return { clicked: true, openedChannel: true };
          }
          return { clicked: true, openedChannel: false, alreadyExpanded: true };
        }
        humanClick(treeItem);
        return { clicked: true, openedChannel: false, wasCollapsed: true };
      }
      const clickable = el.closest('[data-tid*="team-card"], [role="treeitem"], [role="listitem"], [role="button"], button, a') || el;
      humanClick(clickable);
      return { clicked: true, openedChannel: true };
    }
  }
  return { clicked: false };
}

function listAcademicChannelsForTeam(targetCourseName) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  const academicChRe = /^(general|عامة|lectures?|محاضرات|المحاضرات|labs?|معامل|المعامل|اللابات|sections?|سكاشن|السكاشن|tutorials?|تمارين|sheets?|شيتات|الشيتات|assignments?|واجبات|الواجبات|materials?|ماتيريال|exams?|امتحانات|projects?|مشاريع|announcements?|إعلانات)/i;
  const allItems = Array.from(document.querySelectorAll('[role="treeitem"]'));
  let foundIdx = -1;
  for (let i = 0; i < allItems.length; i++) {
    const it = allItems[i];
    if (it.getAttribute('aria-level') !== '1') continue;
    const txt = norm(it.textContent);
    if (txt === target || (txt.includes(target) && txt.length <= target.length + 14) || (target.includes(txt) && txt.length >= 6)) {
      foundIdx = i;
      break;
    }
  }
  const rawNames = [];
  if (foundIdx >= 0) {
    for (let i = foundIdx + 1; i < allItems.length; i++) {
      const it = allItems[i];
      if (it.getAttribute('aria-level') === '1') break;
      const lbl = clean(it.textContent).replace(/\d+\s*(unread|new)$/i, '').trim();
      if (lbl && lbl.length <= 60) rawNames.push(lbl);
    }
  }
  const seen = new Set();
  const chosen = [];
  for (const ch of rawNames) {
    const low = ch.toLowerCase();
    if ((low === 'general' || low === 'عامة' || /^general\b/.test(low)) && !seen.has(low)) {
      seen.add(low);
      chosen.push(ch);
    }
  }
  for (const ch of rawNames) {
    if (chosen.length >= 5) break;
    const low = ch.toLowerCase();
    if (seen.has(low)) continue;
    if (academicChRe.test(ch)) {
      seen.add(low);
      chosen.push(ch);
    }
  }
  return chosen;
}

function clickChannelInTeam(targetCourseName, channelName) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  const chan = norm(channelName);
  if (!target || !chan) return { clicked: false };
  const allItems = Array.from(document.querySelectorAll('[role="treeitem"]'));
  let foundIdx = -1;
  for (let i = 0; i < allItems.length; i++) {
    const it = allItems[i];
    if (it.getAttribute('aria-level') !== '1') continue;
    const txt = norm(it.textContent);
    if (txt === target || (txt.includes(target) && txt.length <= target.length + 14) || (target.includes(txt) && txt.length >= 6)) {
      foundIdx = i;
      break;
    }
  }
  if (foundIdx >= 0) {
    for (let i = foundIdx + 1; i < allItems.length; i++) {
      const it = allItems[i];
      if (it.getAttribute('aria-level') === '1') break;
      const txt = norm(it.textContent);
      if (txt === chan || txt.startsWith(chan)) {
        const humanClick = (node) => {
          if (!node) return;
          node.scrollIntoView({ block: 'center', behavior: 'instant' });
          const r = node.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
          try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
          try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
          try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
          try { node.focus({ preventScroll: true }); } catch {}
          try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
          try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
          try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
        };
        humanClick(it);
        return { clicked: true, channel: channelName };
      }
    }
  }
  return { clicked: false };
}

function getVisibleTeamsChannelHeader() {
  const ignoreRe = /^(general|posts|shared|files|microsoft teams|all teams|teams|documents|activity|chat|عامة|الملفات|المشتركة)$/i;
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const sels = [
    '[data-tid="channel-header-team-name"]',
    '[data-tid="team-channel-header"] [dir="auto"]',
    '[data-tid="team-header-title"]',
    '[data-tid="channel-header-title"]',
    '[data-tid*="team-header"] [title]',
    '[data-tid*="team-name-text"]',
    'nav h1', 'nav h2', 'aside h1', 'aside h2',
  ];
  for (const sel of sels) {
    const el = document.querySelector(sel);
    const t = clean(el ? (el.getAttribute('title') || el.textContent) : '');
    if (t.length >= 3 && t.length <= 120 && !ignoreRe.test(t)) return t;
  }
  if (document.title) {
    const parts = document.title.split('|').map(clean).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return '';
}

function goBackToAllTeams() {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const sel of ['[data-tid="back-to-teams-button"]', '[data-tid*="all-teams"]', 'button[aria-label*="All teams" i]', 'a[aria-label*="All teams" i]', 'button[aria-label*="جميع الفرق"]', '[data-tid="app-bar-teams"]', 'button[aria-label="Teams" i]', 'button[aria-label="الفرق"]']) {
    const el = document.querySelector(sel);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) { el.click(); return { navigatedBack: true }; }
    }
  }
  for (const btn of document.querySelectorAll('button, a, [role="button"]')) {
    const txt = norm(btn.textContent);
    if (txt === 'all teams' || txt === 'جميع الفرق' || txt === 'كل الفرق') { btn.click(); return { navigatedBack: true }; }
  }
  return { navigatedBack: false };
}

function ensurePostsStreamOpen(targetCourseName) {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { switchedToPosts: false, skippedNonTeams: true };
  }
  const humanClick = (node) => {
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { node.focus({ preventScroll: true }); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  let foundTeam = false;
  for (const item of document.querySelectorAll('[role="treeitem"]')) {
    const txt = norm(item.textContent);
    if (!foundTeam && (txt === target || txt.includes(target))) { foundTeam = true; continue; }
    if (foundTeam) {
      if (txt === 'general' || txt === 'عامة' || item.getAttribute('aria-level') === '2') { humanClick(item); break; }
      if (item.getAttribute('aria-level') === '1') break;
    }
  }
  let hasChannelTabs = false;
  for (const tabEl of document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]')) {
    const txt = norm(tabEl.textContent || tabEl.getAttribute('aria-label') || '');
    if (txt === 'posts' || txt === 'المنشورات' || txt === 'shared' || txt === 'files' || txt === 'المشتركة' || txt === 'الملفات' || /^shared(?:\s|$)/.test(txt) || /^files(?:\s|$)/.test(txt)) {
      hasChannelTabs = true;
      if (txt === 'posts' || txt === 'المنشورات') {
        const rect = tabEl.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
        if (tabEl.getAttribute('aria-selected') !== 'true') { humanClick(tabEl); return { switchedToPosts: true }; }
      }
    }
  }
  if (!foundTeam && !hasChannelTabs) {
    for (const el of document.querySelectorAll('[role="treeitem"], nav a, nav button, aside a, aside button, [data-tid*="channel-list"] [role="button"], [data-tid*="channel-list"] a')) {
      if (el.closest('[data-automationid*="breadcrumb" i], [role="row"], [role="tablist"], [role="main"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const t = norm(el.textContent);
      if (t === 'general' || t === 'عامة') {
        humanClick(el);
        return { switchedToPosts: true, clickedGeneralFallback: true };
      }
    }
  }
  return { switchedToPosts: false };
}

function ensurePostsTabSelectedOnly() {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { switchedToPosts: false, skippedNonTeams: true };
  }
  const humanClick = (node) => {
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { node.focus({ preventScroll: true }); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const tabEl of document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]')) {
    const txt = norm(tabEl.textContent || tabEl.getAttribute('aria-label') || '');
    if (txt === 'posts' || txt === 'المنشورات' || /^posts(?:\s|$)/.test(txt)) {
      const rect = tabEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
      if (tabEl.getAttribute('aria-selected') !== 'true') { humanClick(tabEl); return { switchedToPosts: true }; }
    }
  }
  return { switchedToPosts: false };
}

function bounceTeamsSharedTab() {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { bouncedToPosts: false, skippedNonTeams: true };
  }
  const humanClick = (node) => {
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { node.focus({ preventScroll: true }); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const tabEl of document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]')) {
    const txt = norm(tabEl.textContent || tabEl.getAttribute('aria-label') || '');
    if (txt === 'posts' || txt === 'المنشورات' || /^posts(?:\s|$)/.test(txt)) {
      const rect = tabEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
      humanClick(tabEl);
      return { bouncedToPosts: true };
    }
  }
  return { bouncedToPosts: false };
}

function isSharedTabSelectedOnly() {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { selected: false, skippedNonTeams: true };
  }
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const isSharedTabText = (raw) => {
    const t = norm(raw);
    if (!t || t.length > 36) return false;
    if (/\b(shared with|share|copy link|my files|all files|recent files|options|menu|more|actions|dropdown|settings)\b/i.test(t)) return false;
    return t === 'shared' || t === 'files' || t === 'المشتركة' || t === 'الملفات'
      || /^shared(?:\s|$)/i.test(t) || /^files(?:\s|$)/i.test(t);
  };
  const tabs = document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]');
  for (const el of tabs) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
    if (!isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '')) continue;
    const parentTab = el.closest('[role="tab"]');
    const isSelected = el.getAttribute('aria-selected') === 'true'
      || el.getAttribute('aria-current') === 'page'
      || Boolean(parentTab && parentTab.getAttribute('aria-selected') === 'true');
    if (isSelected) return { selected: true, foundTab: true };
  }
  return { selected: false };
}

function ensureSharedTabOpen(forceClick = false) {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { switched: false, skippedNonTeams: true };
  }
  const humanClick = (el, avoidChevron = false) => {
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const rect = el.getBoundingClientRect();
    const isRtl = (window.getComputedStyle && getComputedStyle(el).direction === 'rtl');
    const offset = Math.min(26, Math.max(8, rect.width * 0.32));
    const cx = avoidChevron
      ? (isRtl ? (rect.right - offset) : (rect.left + offset))
      : (rect.left + rect.width / 2);
    const cy = rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { el.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { el.focus({ preventScroll: true }); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try {
      el.dispatchEvent(new MouseEvent('click', opts));
    } catch {
      try { el.click(); } catch {}
    }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const isSharedTabText = (raw) => {
    const t = norm(raw);
    if (!t || t.length > 36) return false;
    if (/\b(shared with|share|copy link|my files|all files|recent files|options|menu|more|actions|dropdown|settings)\b/i.test(t)) return false;
    return t === 'shared' || t === 'files' || t === 'المشتركة' || t === 'الملفات'
      || /^shared(?:\s|$)/i.test(t) || /^files(?:\s|$)/i.test(t);
  };
  const isPostsTabText = (raw) => {
    const t = norm(raw);
    return t === 'posts' || t === 'المنشورات' || /^posts(?:\s|$)/i.test(t);
  };
  const tablistHasPosts = (el) => {
    const list = el && el.closest ? el.closest('[role="tablist"]') : null;
    if (!list) return false;
    return Array.from(list.querySelectorAll('[role="tab"], button, a')).some((t) => isPostsTabText(t.textContent || t.getAttribute('aria-label') || ''));
  };

  let foundTab = null;
  let fromOverflowMenu = false;

  // Pass 1: Channel [role="tab"] elements near top of viewport, preferring tablist that contains Posts
  // Note: Teams v2 sets aria-haspopup="menu" on the Shared v [role="tab"] itself, so do NOT reject it here.
  const pass1 = Array.from(document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]'));
  const pass1Matches = pass1.filter((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) return false;
    return isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '');
  });
  if (pass1Matches.length > 0) {
    foundTab = pass1Matches.find((el) => tablistHasPosts(el)) || pass1Matches[0];
  }

  // Pass 2: Header button/link fallback (excluding chevron-only menu buttons)
  if (!foundTab) {
    const pass2 = Array.from(document.querySelectorAll('[data-tid*="channel-header"] button, [data-tid*="channel-header"] a, header [role="tablist"] button, [role="tablist"] button'));
    const pass2Matches = pass2.filter((el) => {
      if (el.getAttribute('aria-haspopup') === 'menu') return false;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top >= 260) return false;
      return isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '');
    });
    if (pass2Matches.length > 0) {
      foundTab = pass2Matches.find((el) => tablistHasPosts(el)) || pass2Matches[0];
    }
  }

  // Pass 3: Already-open overflow menu item
  if (!foundTab) {
    const pass3 = Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] button'));
    const pass3Match = pass3.find((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      return isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '');
    });
    if (pass3Match) {
      foundTab = pass3Match;
      fromOverflowMenu = true;
    }
  }

  if (foundTab) {
    const parentTab = foundTab.closest('[role="tab"]');
    const isSelected = !fromOverflowMenu && (
      foundTab.getAttribute('aria-selected') === 'true'
      || foundTab.getAttribute('aria-current') === 'page'
      || Boolean(parentTab && parentTab.getAttribute('aria-selected') === 'true')
    );
    // NEVER click Shared when already selected — clicking again opens the "Shared v" dropdown menu!
    if (isSelected) {
      return { switched: false, alreadyOpen: true, selected: true, needsBounce: Boolean(forceClick), foundTab: true };
    }
    let target = foundTab;
    if (!fromOverflowMenu) {
      const innerCandidates = Array.from(foundTab.querySelectorAll('span, button')).filter((c) => {
        if (c.getAttribute && c.getAttribute('aria-haspopup') === 'menu') return false;
        const h = c.closest && c.closest('[aria-haspopup="menu"]');
        if (h && h !== foundTab) return false;
        if (c.querySelector && c.querySelector('svg')) return false;
        return isSharedTabText(c.textContent || '');
      });
      if (innerCandidates.length > 0) target = innerCandidates[innerCandidates.length - 1];
    }
    humanClick(target, !fromOverflowMenu);
    const selectedAfter = foundTab.getAttribute('aria-selected') === 'true'
      || foundTab.getAttribute('aria-current') === 'page'
      || Boolean(parentTab && parentTab.getAttribute('aria-selected') === 'true');
    return { switched: true, foundTab: true, selected: selectedAfter };
  }

  // Pass 4: Channel tablist overflow ("More" / "...") button
  const tablists = Array.from(document.querySelectorAll('[role="tablist"]'));
  for (const tl of tablists) {
    const rect = tl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
    const hasPosts = Array.from(tl.querySelectorAll('[role="tab"], button, a')).some((t) => isPostsTabText(t.textContent || t.getAttribute('aria-label') || ''));
    if (!hasPosts) continue;
    const moreBtn = Array.from(tl.querySelectorAll('button, [role="button"], [role="tab"]')).find((b) => {
      const br = b.getBoundingClientRect();
      if (br.width === 0 || br.height === 0 || br.top >= 260) return false;
      const lbl = norm((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '') + ' ' + (b.textContent || ''));
      const tid = String(b.getAttribute('data-tid') || '').toLowerCase();
      return tid.includes('overflow') || /\bmore\b|المزيد|^\.\.\.$|^…$/i.test(lbl);
    });
    if (moreBtn) {
      if (moreBtn.getAttribute('aria-expanded') === 'true') {
        return { switched: false, openedOverflow: true, foundTab: false };
      }
      humanClick(moreBtn, false);
      return { switched: false, openedOverflow: true, foundTab: false };
    }
  }

  // Pass 5: Single-team sidebar (teams.cloud.microsoft): course may open on Home page/Classwork where Shared tab is hidden until General is clicked
  for (const el of document.querySelectorAll('[role="treeitem"], nav a, nav button, aside a, aside button, [data-tid*="channel-list"] [role="button"], [data-tid*="channel-list"] a')) {
    if (el.closest('[data-automationid*="breadcrumb" i], [role="row"], [role="tablist"], [role="main"]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const t = norm(el.textContent);
    if (t === 'general' || t === 'عامة') {
      humanClick(el, false);
      return { switched: false, switchedToGeneral: true, alreadyOpen: false, foundTab: false };
    }
  }
  return { switched: false, alreadyOpen: false, foundTab: false };
}

async function discoverTenantSpSitesAsync() {
  const host = String(location.hostname || '').toLowerCase();
  const isSp = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(host);
  if (!isSp) return { isSp: false, origin: '', mainTenantOrigin: '', sites: [] };
  const mainTenantOrigin = location.origin.replace(/-my(\.sharepoint(?:-df)?\.com)$/i, '$1');
  const isMyHost = /-my\.sharepoint(?:-df)?\.com$/i.test(host);
  if (isMyHost) {
    return { isSp: true, isMyHost: true, origin: location.origin, mainTenantOrigin, sites: [] };
  }
  const isSpAuthRedirect = (resp) => {
    if (!resp || !resp.redirected) return false;
    try {
      const u = new URL(String(resp.url || ''));
      return u.protocol === 'https:' && /^(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)$/i.test(u.hostname);
    } catch {
      return false;
    }
  };
  try {
    const qUrl = location.origin + "/_api/search/query?querytext=" + encodeURIComponent("'contentclass:STS_Site'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=100";
    const resp = await fetch(qUrl, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
    if (resp.status === 401 || resp.status === 429 || isSpAuthRedirect(resp)) {
      return { isSp: true, isMyHost: false, circuitBroken: true, status: (resp.status === 401 || resp.status === 429) ? resp.status : 401, origin: location.origin, mainTenantOrigin, sites: [] };
    }
    if (!resp.ok) return { isSp: true, isMyHost: false, origin: location.origin, mainTenantOrigin, sites: [] };
    const data = await resp.json();
    const rows = (data && data.d && data.d.query && data.d.query.PrimaryQueryResult && data.d.query.PrimaryQueryResult.RelevantResults && data.d.query.PrimaryQueryResult.RelevantResults.Table && (data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows.results || data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows)) || [];
    const seen = new Set();
    const sites = [];
    for (const row of rows) {
      const cells = (row && row.Cells && (row.Cells.results || row.Cells)) || [];
      let title = '', path = '';
      for (const c of cells) {
        if (!c || !c.Key) continue;
        if (c.Key === 'Title') title = String(c.Value || '').trim();
        else if (c.Key === 'Path') path = String(c.Value || '').trim();
      }
      if (!path) continue;
      try {
        const u = new URL(path);
        if (u.protocol !== 'https:' || u.origin !== location.origin) continue;
        const decPath = decodeURIComponent(u.pathname).replace(/\/+$/, '');
        const m = decPath.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
        if (!m) continue;
        const sitePath = m[1];
        const siteUrl = u.origin + sitePath;
        const key = siteUrl.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        sites.push({ title, siteUrl, sitePath });
      } catch {}
    }
    return { isSp: true, isMyHost: false, origin: location.origin, mainTenantOrigin, sites };
  } catch {
    return { isSp: true, isMyHost: false, origin: location.origin, mainTenantOrigin, sites: [] };
  }
}

async function scanSharedFrameAsync(courseFallback, skipSiteUrls, allowUnseenFallback = false, otherCourseNames = [], restOnly = false, explicitSiteUrl = '') {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const safeDecode = (s) => { try { return decodeURIComponent(String(s || '')); } catch { return String(s || ''); } };
  const isSpHost = (h) => /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(String(h || ''));
  const isOneDriveHost = (h) => {
    const low = String(h || '').toLowerCase();
    return low === 'onedrive.cloud.microsoft' || low === 'onedrive.live.com';
  };
  const isSpUrl = (raw) => {
    try {
      const u = new URL(String(raw || ''));
      return u.protocol === 'https:' && isSpHost(u.hostname);
    } catch {
      return false;
    }
  };
  const host = location.hostname.toLowerCase();
  const isSp = isSpHost(host) || isOneDriveHost(host);
  if (isSp && typeof window !== 'undefined' && window.innerWidth === 0 && window.innerHeight === 0) {
    return { skippedHidden: true, usedRest: false, files: [], folders: [] };
  }
  const fileExtRe = /\.(pdf|docx?|pptx?|ppsx|xlsx?|csv|zip|rar|7z|tar|gz|bz2|mp4|mkv|mov|avi|webm|mp3|m4a|wav|png|jpe?g|webp|gif|bmp|heic|svg|txt|md|rtf|odt|ods|json|xml|sql|java|py|cpp|c|h|cs|ts|tsx|jsx|ipynb|html|js|m|mat|r|rmd|pbix|apk|exe|iso)$/i;
  const ignoreRowRe = /^(name|modified|modified by|file size|type|add column|all documents|in messages|in channels|add view|share|copy link|documents|microsoft teams|الاسم|تاريخ التعديل|تم التعديل بواسطة)$/i;
  const cleanBidi = (s) => String(s || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const ignoreCourseRe = /^(general|posts|shared|files|microsoft teams|all teams|teams|documents|activity|chat|عامة|الملفات|المشتركة)$/i;
  const junkFileRe = /^(~\$|\.|desktop\.ini$|thumbs\.db$)/i;
  const skipExtRe = /\.(tmp|url|lnk)$/i;
  const gradeHintRe = /(?:midterm|mid-term|quiz|marks|grades|scores|results|درجات|ميدتيرم|ميدترم|كويز)/i;

  const resolveSpSiteInfo = () => {
    const ctx = window._spPageContextInfo || {};
    let siteUrl = (ctx.webAbsoluteUrl && isSpUrl(ctx.webAbsoluteUrl)) ? String(ctx.webAbsoluteUrl).replace(/\/+$/, '') : '';
    let sitePath = siteUrl && ctx.webServerRelativeUrl ? safeDecode(ctx.webServerRelativeUrl).replace(/\/+$/, '') : '';
    if (siteUrl && !sitePath) {
      try {
        const spm = safeDecode(new URL(siteUrl).pathname).match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
        if (spm) sitePath = spm[1].replace(/\/+$/, '');
      } catch {}
    }
    let rootFolder = '';
    const webTitle = (ctx.webTitle && !ignoreCourseRe.test(clean(ctx.webTitle))) ? clean(ctx.webTitle) : '';

    const setSitePair = (url, path) => {
      if (siteUrl || !isSpUrl(url)) return;
      const cleanPath = safeDecode(path).replace(/\/+$/, '');
      if (!/^\/(?:sites|teams)\/[^/?#]+$/i.test(cleanPath)) return;
      siteUrl = String(url).replace(/\/+$/, '');
      sitePath = cleanPath;
    };

    const parseSpCandidate = (rawVal) => {
      const val = String(rawVal || '').trim();
      if (!val) return;
      try {
        if (/^https?:\/\//i.test(val)) {
          const u = new URL(val);
          if (u.protocol === 'https:' && isSpHost(u.hostname)) {
            const decPath = safeDecode(u.pathname);
            const mp = decPath.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
            if (mp) {
              setSitePair(u.origin + mp[1], mp[1]);
              if (!rootFolder && /^\/(?:sites|teams|personal)\//i.test(decPath) && /\/Shared Documents/i.test(decPath)) {
                rootFolder = decPath.replace(/\/+$/, '');
              }
            }
          }
          return;
        }
      } catch {}
      const decoded = safeDecode(val);
      const mp = decoded.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
      if (mp && isSpHost(location.hostname)) {
        setSitePair(location.origin + mp[1], mp[1]);
      }
      if (!rootFolder && /^\/(?:sites|teams|personal)\//i.test(decoded) && /\/Shared Documents/i.test(decoded)) {
        rootFolder = decoded.replace(/\/+$/, '');
      }
    };

    const mPath = safeDecode(location.pathname).match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
    if (mPath && isSpHost(location.hostname)) {
      setSitePair(location.origin + mPath[1], mPath[1]);
    }

    const qs = new URLSearchParams(location.search);
    for (const k of ['RootFolder', 'rootFolder', 'id', 'siteUrl', 'webUrl', 'listurl']) {
      const v = qs.get(k);
      if (!v) continue;
      if (k === 'RootFolder' || k === 'rootFolder' || k === 'id') {
        const dec = safeDecode(v).trim();
        if (!rootFolder && /^\/(?:sites|teams|personal)\//i.test(dec)) {
          rootFolder = dec.replace(/\/+$/, '');
        }
      }
      parseSpCandidate(v);
    }

    const skipUrlSet = new Set((Array.isArray(skipSiteUrls) ? skipSiteUrls : []).map((s) => String(s || '').toLowerCase().replace(/\/+$/, '')));
    const isSkippedSite = (u) => skipUrlSet.has(String(u || '').toLowerCase().replace(/\/+$/, ''));
    if (!siteUrl && typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      try {
        const resEntries = performance.getEntriesByType('resource') || [];
        const spResRe = /^(https:\/\/(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com)(\/(?:sites|teams)\/[^/?#]+)/i;
        let fallbackMatch = null;
        for (let i = resEntries.length - 1; i >= 0; i--) {
          const name = String((resEntries[i] && resEntries[i].name) || '');
          const mr = name.match(spResRe);
          if (!mr) continue;
          const candSite = mr[1] + mr[2];
          if (isSkippedSite(candSite)) continue;
          if (/\/_api\/|\/Shared(?:%20|\s)Documents/i.test(name)) {
            setSitePair(candSite, mr[2]);
            break;
          }
          if (!fallbackMatch) fallbackMatch = mr;
        }
        if (!siteUrl && fallbackMatch) {
          setSitePair(fallbackMatch[1] + fallbackMatch[2], fallbackMatch[2]);
        }
      } catch {}
    }

    if (!siteUrl) {
      const els = document.querySelectorAll('a[href*=".sharepoint.com/sites/"], a[href*=".sharepoint.com/teams/"], link[href*=".sharepoint.com/sites/"], link[href*=".sharepoint.com/teams/"]');
      for (const el of els) {
        const href = el.getAttribute('href') || '';
        const hm = href.match(/^(https:\/\/(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com\/(?:sites|teams)\/[^/?#]+)/i);
        if (hm && isSkippedSite(hm[1])) continue;
        parseSpCandidate(href);
        if (siteUrl) break;
      }
    }

    let origin = '';
    if (siteUrl && isSpUrl(siteUrl)) {
      try { origin = new URL(siteUrl).origin; } catch {}
    }
    if (!origin && isSpHost(location.hostname)) origin = location.origin;
    if (!rootFolder && sitePath) rootFolder = sitePath + '/Shared Documents/General';
    return { siteUrl, sitePath, origin, rootFolder, webTitle };
  };

  const stopWords = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course', 'shared', 'documents']);
  const sigTokens = (raw) => {
    const spaced = String(raw || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ');
    return new Set(spaced.split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t)));
  };
  const hasArabic = (s) => /[\u0600-\u06ff]/.test(String(s || ''));
  const hasLatin = (s) => /[a-zA-Z]/.test(String(s || ''));
  const courseMatchesStrict = (targetName, spTitle, spPath, isUnseenSite = false) => {
    if (!targetName) return true;
    const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
    const tSlug = String(targetName).toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    const pSlug = cleanPath.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    const wSlug = String(spTitle || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    if (tSlug && ((pSlug && (tSlug.includes(pSlug) || pSlug.includes(tSlug))) || (wSlug && (tSlug.includes(wSlug) || wSlug.includes(tSlug))))) return true;
    const tToks = sigTokens(targetName);
    const sToks = new Set([...sigTokens(spTitle), ...sigTokens(cleanPath)]);
    if (!tToks.size || !sToks.size) return false;
    for (const tk of tToks) {
      if (sToks.has(tk)) return true;
      if (tk.length >= 4 && ((pSlug && pSlug.includes(tk)) || (wSlug && wSlug.includes(tk)))) return true;
    }
    if (isUnseenSite) {
      const ordered = String(targetName).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter((t) => t.length >= 2 && !stopWords.has(t));
      const acr = ordered.map((t) => t[0]).join('');
      if (acr.length >= 2 && ((pSlug && pSlug.includes(acr)) || sToks.has(acr) || (wSlug && wSlug.startsWith(acr)))) return true;
      const spCombined = String(spTitle || '') + ' ' + cleanPath;
      const isCrossScript = (hasArabic(targetName) && !hasArabic(spCombined) && hasLatin(spCombined))
        || (hasLatin(targetName) && !hasLatin(spCombined) && hasArabic(spCombined));
      if (isCrossScript) return true;
    }
    return false;
  };
  const courseMatchesSp = (targetName, spTitle, spPath, isUnseenSite = false, allowUnseen = false) => {
    if (!targetName) return true;
    if (courseMatchesStrict(targetName, spTitle, spPath, isUnseenSite)) return true;
    const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
    const tToks = sigTokens(targetName);
    const sToks = new Set([...sigTokens(spTitle), ...sigTokens(cleanPath)]);
    if (!tToks.size || !sToks.size) return true;
    if (isUnseenSite && allowUnseen) return true;
    return false;
  };

  const results = { usedRest: false, hasClassMaterialsRest: false, siteUrl: '', activeCourse: courseFallback || '', currentFolder: 'General', channelUrl: location.href, files: [], folders: [], discoveredFolders: [] };

  if (!isSp && !results.activeCourse) {
    const hdrSels = [
      '[data-tid="channel-header-team-name"]',
      '[data-tid="team-channel-header"] [dir="auto"]',
      '[data-tid="team-header-title"]',
      '[data-tid="channel-header-title"]',
      '[data-tid*="team-header"] [title]',
      '[data-tid*="team-name-text"]',
      'nav h1', 'nav h2', 'aside h1', 'aside h2',
      '[data-tid*="channel-header"] h1', '[data-tid*="channel-header"] h2',
    ];
    for (const sel of hdrSels) {
      const el = document.querySelector(sel);
      const t = clean(el ? (el.getAttribute('title') || el.textContent) : '');
      if (t.length >= 3 && t.length <= 100 && !ignoreCourseRe.test(t)) {
        results.activeCourse = t;
        break;
      }
    }
    if (!results.activeCourse && document.title) {
      const parts = document.title.split('|').map(clean).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreCourseRe.test(p));
      if (parts.length > 0) results.activeCourse = parts[parts.length - 1];
    }
  }

  const spInfo = resolveSpSiteInfo();
  if (spInfo.siteUrl) results.siteUrl = spInfo.siteUrl;

  if (isSp && ((spInfo.siteUrl && isSpUrl(spInfo.siteUrl)) || (explicitSiteUrl && isSpUrl(explicitSiteUrl)))) {
    try {
      let sitePath = spInfo.sitePath;
      let siteUrl = spInfo.siteUrl;
      let webTitle = spInfo.webTitle;
      let rootFolder = spInfo.rootFolder || '';
      let usedExplicitSite = false;
      const skipList = Array.isArray(skipSiteUrls) ? skipSiteUrls.map((s) => String(s || '').toLowerCase()) : [];

      const isSpAuthRedirect = (resp) => {
        if (!resp || !resp.redirected) return false;
        try {
          const u = new URL(String(resp.url || ''));
          return u.protocol === 'https:' && /^(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)$/i.test(u.hostname);
        } catch {
          return false;
        }
      };
      const spFailStatus = (resp) => ((resp && (resp.status === 401 || resp.status === 429)) ? resp.status : 401);

      // Validate optional explicitSiteUrl (same-origin only)
      if (explicitSiteUrl) {
        try {
          const eu = new URL(String(explicitSiteUrl).trim());
          const ePathM = safeDecode(eu.pathname).match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
          const ePathClean = ePathM ? ePathM[1].replace(/\/+$/, '') : '';
          const eBadSeg = !ePathClean || ePathClean.includes('\\') || /[\x00-\x1f\x7f]/.test(ePathClean) || ePathClean.split('/').some((s) => s === '..' || s === '.');
          if (eu.protocol === 'https:' && eu.port === '' && isSpHost(eu.hostname) && eu.origin === location.origin && !eBadSeg) {
            sitePath = ePathClean;
            siteUrl = eu.origin + sitePath;
            results.siteUrl = siteUrl;
            rootFolder = sitePath + '/Shared Documents/General';
            webTitle = '';
            usedExplicitSite = true;
          }
        } catch {}
      }

      if (!webTitle && siteUrl) {
        try {
          const wResp = await fetch(siteUrl + '/_api/web?$select=Title', { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
          if (wResp.status === 401 || wResp.status === 429 || isSpAuthRedirect(wResp)) {
            return { circuitBroken: true, status: spFailStatus(wResp), siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
          }
          if (wResp.ok) {
            const wData = await wResp.json();
            const wt = clean((wData && wData.d && wData.d.Title) || '');
            if (wt && !ignoreCourseRe.test(wt)) webTitle = wt;
          }
        } catch {}
      }

      const isAlreadySeen = !usedExplicitSite && Boolean(siteUrl && skipList.includes(siteUrl.toLowerCase()));
      const matchesTargetStrict = usedExplicitSite || (courseFallback ? courseMatchesStrict(courseFallback, webTitle, sitePath, !isAlreadySeen) : true);
      const matchedOtherCourse = (!usedExplicitSite && courseFallback && !matchesTargetStrict && Array.isArray(otherCourseNames))
        ? (otherCourseNames.find((oc) => oc && oc.toLowerCase() !== courseFallback.toLowerCase() && courseMatchesStrict(oc, webTitle, sitePath, true)) || '')
        : '';
      const isMismatch = !usedExplicitSite && Boolean(courseFallback && (webTitle || sitePath) && !courseMatchesSp(courseFallback, webTitle, sitePath, !isAlreadySeen, Boolean(allowUnseenFallback)));

      // Inline same-origin stale-iframe rescue via SharePoint Search API
      if (!usedExplicitSite && courseFallback && !/-my\.sharepoint(?:-df)?\.com$/i.test(location.hostname) && (isAlreadySeen || matchedOtherCourse || isMismatch)) {
        const parseSearchRows = (data) => {
          const rows = (data && data.d && data.d.query && data.d.query.PrimaryQueryResult && data.d.query.PrimaryQueryResult.RelevantResults && data.d.query.PrimaryQueryResult.RelevantResults.Table && (data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows.results || data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows)) || [];
          const out = [], seenU = new Set();
          for (const row of rows) {
            const cells = (row && row.Cells && (row.Cells.results || row.Cells)) || [];
            let title = '', path = '';
            for (const c of cells) {
              if (!c || !c.Key) continue;
              if (c.Key === 'Title') title = String(c.Value || '').trim();
              else if (c.Key === 'Path') path = String(c.Value || '').trim();
            }
            if (!path) continue;
            try {
              const u = new URL(path);
              if (u.protocol !== 'https:' || u.origin !== location.origin) continue;
              const dec = safeDecode(u.pathname).replace(/\/+$/, '');
              const pm = dec.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
              if (!pm) continue;
              const sPath = pm[1];
              const sUrl = u.origin + sPath;
              if (seenU.has(sUrl.toLowerCase())) continue;
              seenU.add(sUrl.toLowerCase());
              out.push({ title, siteUrl: sUrl, sitePath: sPath });
            } catch {}
          }
          return out;
        };
        const pickSafeCandidate = (cands) => cands.find((cand) => {
          if (skipList.includes(cand.siteUrl.toLowerCase())) return false;
          if (!courseMatchesStrict(courseFallback, cand.title, cand.sitePath, false)) return false;
          const conflicts = Array.isArray(otherCourseNames) && otherCourseNames.some((oc) => oc && oc.toLowerCase() !== courseFallback.toLowerCase() && courseMatchesStrict(oc, cand.title, cand.sitePath, false));
          return !conflicts;
        }) || null;

        const isUnexpectedRedirect = (resp) => {
          if (!resp || !resp.redirected) return false;
          try { return new URL(String(resp.url || '')).origin !== location.origin; } catch { return true; }
        };
        let rescueSite = null;
        try {
          const q1 = location.origin + "/_api/search/query?querytext=" + encodeURIComponent("'contentclass:STS_Site'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=100";
          const r1 = await fetch(q1, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
          if (r1.status === 401 || r1.status === 429 || isSpAuthRedirect(r1)) {
            return { circuitBroken: true, status: spFailStatus(r1), siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
          }
          if (r1.ok && !isUnexpectedRedirect(r1)) rescueSite = pickSafeCandidate(parseSearchRows(await r1.json()));
          if (!rescueSite) {
            const kqlOps = /^(?:and|or|not|near|onear|words|xrank)$/i;
            const safeTokens = String(courseFallback || '').replace(/[^A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 ]+/g, ' ').split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t.toLowerCase()) && !kqlOps.test(t)).slice(0, 4);
            if (safeTokens.length > 0) {
              const quoted = safeTokens.map((t) => '"' + t + '"').join(' ');
              const q2 = location.origin + "/_api/search/query?querytext=" + encodeURIComponent("'(contentclass:STS_Site OR contentclass:STS_Web) " + quoted + "'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=30";
              const r2 = await fetch(q2, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
              if (r2.status === 401 || r2.status === 429 || isSpAuthRedirect(r2)) {
                return { circuitBroken: true, status: spFailStatus(r2), siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
              }
              if (r2.ok && !isUnexpectedRedirect(r2)) rescueSite = pickSafeCandidate(parseSearchRows(await r2.json()));
            }
          }
        } catch {}

        if (rescueSite) {
          siteUrl = rescueSite.siteUrl;
          sitePath = rescueSite.sitePath;
          webTitle = rescueSite.title || courseFallback;
          rootFolder = sitePath + '/Shared Documents/General';
          results.siteUrl = siteUrl;
          results.resolvedViaTenantSearch = true;
          usedExplicitSite = true;
        }
      }

      if (!usedExplicitSite) {
        if (isAlreadySeen) {
          return { skippedStale: true, siteUrl, activeCourse: webTitle, usedRest: false, files: [], folders: [] };
        }
        if (matchedOtherCourse) {
          return {
            skippedStale: true,
            staleOtherCourse: matchedOtherCourse,
            mismatchInfo: { siteUrl, webTitle, sitePath, staleOtherCourse: matchedOtherCourse },
            siteUrl,
            activeCourse: webTitle,
            usedRest: false,
            files: [],
            folders: [],
          };
        }
        if (isMismatch) {
          return { skippedMismatch: true, mismatchInfo: { siteUrl, webTitle, sitePath }, siteUrl, activeCourse: webTitle, usedRest: false, files: [], folders: [] };
        }
      }
      if (!results.activeCourse && webTitle) results.activeCourse = webTitle;

      if (!rootFolder && sitePath) rootFolder = sitePath + '/Shared Documents/General';

      let libRoot = '';
      if (rootFolder) {
        const mLib = rootFolder.match(/^(.*?\/Shared Documents)(?:\/|$)/i);
        if (mLib) libRoot = mLib[1];
      }
      if (!libRoot && sitePath) libRoot = sitePath + '/Shared Documents';

      const collectedMeta = [];
      const seenPaths = new Set();
      const visitedFolders = new Set();
      const discoveredFolders = [];
      const seenDiscFolders = new Set();
      const recordDiscFolder = (segs, modAt = '', modBy = '') => {
        const cleanSegs = (segs || []).map((s) => cleanBidi(String(s || '').trim())).filter(Boolean);
        if (!cleanSegs.length) return;
        const fk = cleanSegs.join('/').toLowerCase();
        if (seenDiscFolders.has(fk)) return;
        seenDiscFolders.add(fk);
        discoveredFolders.push({
          folder: cleanSegs.join(' / '),
          folderPath: cleanSegs,
          modifiedAt: String(modAt || ''),
          modifiedBy: String(modBy || ''),
        });
      };
      const REST_MAX_DEPTH = 8;
      const REST_MAX_FOLDERS = 120;
      let restCircuitBroken = false;
      let restCircuitStatus = 0;

      const detectFileTypeLocal = (fname) => {
        const ext = (String(fname || '').split('?')[0].split('.').pop() || '').toLowerCase();
        if (ext === 'pdf') return 'pdf';
        if (['ppt', 'pptx', 'ppsx'].includes(ext)) return 'ppt';
        if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'word';
        if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'excel';
        if (['mp4', 'mkv', 'mov', 'avi', 'webm'].includes(ext)) return 'video';
        if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
        if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
        return 'other';
      };

      const isSafeSpRelPath = (rawP, confineBase) => {
        const p = String(rawP || '').replace(/\/+$/, '');
        if (!p || /[\x00-\x1f\x7f\\]/.test(p) || p.split('/').some((seg) => seg === '..' || seg === '.')) return false;
        const base = String(confineBase || '').toLowerCase().replace(/\/+$/, '');
        if (!base) return false;
        const pLow = p.toLowerCase();
        return pLow === base || pLow.startsWith(base + '/');
      };
      const fetchSpFolder = async (folderPath, labelPrefix, depth, confineRoot = '') => {
        if (!siteUrl || restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) return false;
        const effConfine = confineRoot || libRoot || sitePath;
        if (!isSafeSpRelPath(folderPath, effConfine)) return false;
        const fpKey = String(folderPath || '').toLowerCase().replace(/\/+$/, '');
        if (!fpKey || visitedFolders.has(fpKey)) return false;
        visitedFolders.add(fpKey);
        if (depth > 0) {
          await new Promise((r) => setTimeout(r, 800 + Math.floor(Math.random() * 700)));
        }

        const safeFolder = String(folderPath || '').replace(/'/g, "''");
        let resp = await fetch(
          siteUrl + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + encodeURIComponent(safeFolder) + "')?$expand=Folders,Files,Files/ModifiedBy",
          { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' }
        );
        if (resp.status === 401 || resp.status === 429 || isSpAuthRedirect(resp)) {
          restCircuitBroken = true;
          restCircuitStatus = spFailStatus(resp);
          return false;
        }
        if (resp.status === 400 || resp.status === 404 || resp.status === 501) {
          resp = await fetch(
            siteUrl + "/_api/web/GetFolderByServerRelativeUrl('" + encodeURIComponent(safeFolder) + "')?$expand=Folders,Files,Files/ModifiedBy",
            { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' }
          );
          if (resp.status === 401 || resp.status === 429 || isSpAuthRedirect(resp)) {
            restCircuitBroken = true;
            restCircuitStatus = spFailStatus(resp);
            return false;
          }
        }
        if (!resp.ok) return false;
        const data = await resp.json();
        const d = data && data.d;
        if (!d) return false;

        const folderSegs = (labelPrefix || 'General').split('/').map((s) => s.trim()).filter(Boolean);
        const normLabel = folderSegs.join(' / ') || 'General';
        if (labelPrefix) {
          recordDiscFolder(folderSegs, d.TimeLastModified ? String(d.TimeLastModified).slice(0, 10) : '', '');
        }
        const spFiles = (d.Files && (d.Files.results || d.Files)) || [];
        for (const f of spFiles) {
          if (!f || !f.Name) continue;
          const rawFname = String(f.Name);
          const fname = cleanBidi(rawFname) || rawFname;
          if (junkFileRe.test(fname) || skipExtRe.test(fname)) continue;
          const rel = f.ServerRelativeUrl || '';
          if (rel && !isSafeSpRelPath(rel, effConfine)) continue;
          const relKey = rel.toLowerCase() || (normLabel + '|' + fname).toLowerCase();
          if (seenPaths.has(relKey)) continue;
          seenPaths.add(relKey);
          const safeRel = String(rel || '').replace(/'/g, "''");
          const restValueUrl = (siteUrl && rel)
            ? (siteUrl + "/_api/web/GetFileByServerRelativePath(decodedurl='" + encodeURIComponent(safeRel) + "')/$value")
            : '';
          const dlUrl = rel ? (siteUrl + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(rel)) : '';
          const viewUrl = rel ? ((spInfo.origin || location.origin) + rel) : location.href;
          collectedMeta.push({
            name: fname,
            fileType: detectFileTypeLocal(fname),
            folder: normLabel,
            folderPath: folderSegs,
            courseGuess: results.activeCourse || webTitle,
            serverRelativeUrl: rel,
            restValueUrl,
            downloadUrl: dlUrl,
            viewUrl,
            sizeBytes: Number(f.Length || 0),
            modifiedBy: (f.ModifiedBy && f.ModifiedBy.Title) ? String(f.ModifiedBy.Title) : '',
            modifiedAt: f.TimeLastModified ? String(f.TimeLastModified).slice(0, 10) : '',
            previewBase64: '',
            previewMime: '',
          });
        }

        const spFolders = (d.Folders && (d.Folders.results || d.Folders)) || [];
        for (const sub of spFolders) {
          if (restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) break;
          if (!sub || !sub.Name) continue;
          const sname = cleanBidi(String(sub.Name));
          if (!sname || sname === 'Forms' || sname.startsWith('_') || sname.startsWith('.')) continue;
          if (depth === 0 || (depth === 1 && /^general$/i.test(labelPrefix))) results.folders.push(sname);
          const basePrefix = labelPrefix ? labelPrefix : (/^(class materials|مواد الفئة)$/i.test(sname) ? 'General' : '');
          const nextLabel = basePrefix ? (basePrefix + ' / ' + sname) : sname;
          const subModAt = sub.TimeLastModified ? String(sub.TimeLastModified).slice(0, 10) : '';
          recordDiscFolder(nextLabel.split('/'), subModAt, '');
          if (depth < REST_MAX_DEPTH && sub.ServerRelativeUrl) {
            const confinePrefix = String(confineRoot || libRoot || sitePath || '').toLowerCase().replace(/\/+$/, '');
            const subRelLow = String(sub.ServerRelativeUrl || '').toLowerCase();
            if (confinePrefix && !subRelLow.startsWith(confinePrefix + '/')) continue;
            await fetchSpFolder(sub.ServerRelativeUrl, nextLabel, depth + 1, confineRoot || libRoot || sitePath);
          }
        }
        return true;
      };

      let ok = false;
      if (siteUrl && libRoot) {
        ok = await fetchSpFolder(libRoot, '', 0, libRoot);
      }
      if (!restCircuitBroken && (!ok || collectedMeta.length === 0) && siteUrl && rootFolder) {
        const okGen = await fetchSpFolder(rootFolder, 'General', 1, libRoot || sitePath);
        ok = ok || okGen;
      }

      // CRITICAL FIX (Teams for Education): Class Materials is a SEPARATE SharePoint Document Library!
      // Always discover & crawl it even when Shared Documents already returned files.
      let cmLibCrawled = false;
      if (!restCircuitBroken && siteUrl) {
        try {
          const listsResp = await fetch(
            siteUrl + "/_api/web/lists?$filter=" + encodeURIComponent("BaseTemplate eq 101 and Hidden eq false") + "&$select=Title,RootFolder/ServerRelativeUrl&$expand=RootFolder",
            { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' }
          );
          if (listsResp.status === 401 || listsResp.status === 429 || isSpAuthRedirect(listsResp)) {
            restCircuitBroken = true;
            restCircuitStatus = spFailStatus(listsResp);
          } else if (listsResp.ok) {
            const lData = await listsResp.json();
            const lArr = (lData && lData.d && (lData.d.results || lData.d)) || [];
            for (const lst of lArr) {
              if (restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) break;
              const lTitle = cleanBidi(String((lst && lst.Title) || ''));
              const lRoot = (lst && lst.RootFolder && lst.RootFolder.ServerRelativeUrl) ? String(lst.RootFolder.ServerRelativeUrl).replace(/\/+$/, '') : '';
              if (!lRoot) continue;
              const isSystemLib = /^(documents|shared documents|المستندات|site assets|style library|form templates|site pages|preservation hold library|drop off library|microfeed|content and structure reports)$/i.test(lTitle)
                || /\/(shared documents|siteassets|style library|formservertemplates|sitepages|preservationholdlibrary)$/i.test(lRoot);
              if (isSystemLib) continue;
              const isClassMaterials = /^(class materials|مواد الفئة)$/i.test(lTitle) || /\/class materials$/i.test(lRoot);
              if (!sitePath || !isSafeSpRelPath(lRoot, sitePath) || !lRoot.toLowerCase().startsWith(sitePath.toLowerCase() + '/')) continue;
              if (visitedFolders.has(lRoot.toLowerCase())) continue;
              await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 400)));
              const targetLabel = isClassMaterials ? 'General / Class Materials' : ('General / ' + (lTitle || lRoot.split('/').pop()));
              const okCm = await fetchSpFolder(lRoot, targetLabel, 1, lRoot);
              if (okCm) {
                if (isClassMaterials) cmLibCrawled = true;
                ok = true;
              }
            }
          }
        } catch {}
      }
      if (!restCircuitBroken && siteUrl && sitePath && !cmLibCrawled) {
        const cmCandidates = [
          { path: sitePath + '/Class Materials', confine: sitePath + '/Class Materials' },
          { path: sitePath + '/Shared Documents/General/Class Materials', confine: libRoot || sitePath },
          { path: sitePath + '/Shared Documents/Class Materials', confine: libRoot || sitePath },
        ];
        for (const cand of cmCandidates) {
          if (restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) break;
          if (visitedFolders.has(cand.path.toLowerCase())) continue;
          const okCm = await fetchSpFolder(cand.path, 'General / Class Materials', 1, cand.confine);
          if (okCm) { cmLibCrawled = true; ok = true; break; }
        }
      }
      if (restCircuitBroken) {
        return { circuitBroken: true, status: restCircuitStatus || 401, siteUrl, activeCourse: results.activeCourse || webTitle, usedRest: false, files: [], folders: [] };
      }

      if (ok && (collectedMeta.length > 0 || results.folders.length > 0)) {
        const fetchBase64Preview = async (dlUrl) => {
          if (!isSpUrl(dlUrl) || restCircuitBroken) return null;
          try {
            const r = await fetch(dlUrl, { credentials: 'include' });
            if (r.status === 401 || r.status === 429 || isSpAuthRedirect(r)) {
              restCircuitBroken = true;
              restCircuitStatus = spFailStatus(r);
              return null;
            }
            if (!r.ok) return null;
            const clLen = Number(r.headers.get('content-length') || 0);
            if (clLen > 4500000) return null;
            const ctype = String(r.headers.get('content-type') || '').toLowerCase();
            if (ctype.includes('text/html')) return null;
            const blob = await r.blob();
            if (!blob || blob.size < 400 || blob.size > 4500000) return null;
            const buf = await blob.arrayBuffer();
            const bytes = new Uint8Array(buf);
            const isPdf = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
            const isImg = (ctype.startsWith('image/') && !ctype.includes('svg')) || /\.(png|jpe?g|webp|gif)$/i.test(String(dlUrl || '').split('?')[0]);
            if (!isPdf && !isImg) return null;
            const chunks = [];
            const step = 0x8000;
            for (let i = 0; i < bytes.length; i += step) {
              chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step)));
            }
            return { b64: btoa(chunks.join('')), mime: isPdf ? 'application/pdf' : (ctype || 'image/jpeg'), size: blob.size };
          } catch {
            return null;
          }
        };

        const pvCandidates = collectedMeta
          .filter((fm) => fm.downloadUrl && isSpUrl(fm.downloadUrl) && /\.(pdf|png|jpe?g|webp)$/i.test(fm.name) && (fm.sizeBytes === 0 || fm.sizeBytes <= 4500000))
          .sort((a, b) => {
            const ga = gradeHintRe.test(a.name + ' ' + a.folder) ? 0 : 1;
            const gb = gradeHintRe.test(b.name + ' ' + b.folder) ? 0 : 1;
            if (ga !== gb) return ga - gb;
            return (a.sizeBytes || 9999999) - (b.sizeBytes || 9999999);
          });

        let totalPvBytes = 0;
        let pvCount = 0;
        for (const fm of pvCandidates) {
          if (restCircuitBroken || pvCount >= 15 || totalPvBytes >= 10000000) break;
          if (fm.sizeBytes > 0 && totalPvBytes + fm.sizeBytes > 10000000) continue;
          if (pvCount > 0) await new Promise((r) => setTimeout(r, 500 + Math.floor(Math.random() * 400)));
          const pv = await fetchBase64Preview(fm.downloadUrl);
          if (restCircuitBroken) {
            return { circuitBroken: true, status: restCircuitStatus || 401, siteUrl, activeCourse: results.activeCourse || webTitle, usedRest: false, files: [], folders: [] };
          }
          if (pv) {
            fm.previewBase64 = pv.b64;
            fm.previewMime = pv.mime;
            totalPvBytes += pv.size;
            pvCount++;
          }
        }

        results.files = collectedMeta;
        results.discoveredFolders = discoveredFolders;
        results.hasClassMaterialsRest = Boolean(
          cmLibCrawled
          || collectedMeta.some((f) => String(f.folder || '').toLowerCase().includes('class materials'))
          || discoveredFolders.some((d) => String(d.folder || '').toLowerCase().includes('class materials'))
        );
        results.usedRest = true;
        results.currentFolder = 'Shared Documents';
        return results;
      }
    } catch {}
  }

  if (restOnly) {
    return { skippedRestOnly: true, siteUrl: results.siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
  }
  if (courseFallback && results.activeCourse && !courseMatchesSp(courseFallback, results.activeCourse, '', true, Boolean(allowUnseenFallback))) {
    return { skippedMismatch: true, mismatchInfo: { siteUrl: results.siteUrl, webTitle: results.activeCourse, sitePath: '' }, siteUrl: results.siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
  }
  const bcNodes = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, [class*="breadcrumb"] a, nav[aria-label*="breadcrumb" i] button'));
  const bcParts = bcNodes.map((n) => clean(n.textContent)).filter((t) => t && t.length <= 60 && !/^(documents|المستندات)$/i.test(t));
  if (bcParts.length > 0) results.currentFolder = bcParts[bcParts.length - 1];
  results.breadcrumbPath = bcParts;
  results.folderItems = [];
  const detectFileTypeDom = (fname) => {
    const ext = (String(fname || '').split('?')[0].split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return 'pdf';
    if (['ppt', 'pptx', 'ppsx'].includes(ext)) return 'ppt';
    if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'word';
    if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'excel';
    if (['mp4', 'mkv', 'mov', 'avi', 'webm'].includes(ext)) return 'video';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
    return 'other';
  };

  const sitePathB = spInfo.sitePath || '';
  const siteUrlB = spInfo.siteUrl || '';
  const originB = spInfo.origin || '';
  const currentRelFolderB = spInfo.rootFolder || (sitePathB ? (sitePathB + '/Shared Documents/' + (results.currentFolder || 'General')) : '');

  const rowSelectorB = isSp
    ? '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex], [role="grid"] [role="row"], [role="treegrid"] [role="row"], [data-testid="list-row"], [data-automationid="list-row"]'
    : '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex]';
  const seenNames = new Set();
  const collectVisibleRows = () => {
    let added = 0;
    const rows = Array.from(document.querySelectorAll(rowSelectorB));
    for (const row of rows) {
      if (row.getAttribute('aria-rowindex') === '1' || row.querySelector('[role="columnheader"]')) continue;
      const nameEl = row.querySelector('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [data-automationid="field-LinkFilename"], [data-automationid*="LinkFilename" i], [data-automationid*="heroField" i]')
        || row.querySelector('[role="rowheader"] button, [role="rowheader"] a, [role="rowheader"] [title], [role="rowheader"]')
        || row.querySelector('[role="gridcell"] button, [role="gridcell"] a')
        || row.querySelector('button[title*="."], a[title*="."], span[title*="."]');
      const rawNameAttr = nameEl ? nameEl.getAttribute('title') : '';
      const rawNameText = nameEl ? nameEl.textContent : '';
      const titleChild = (nameEl && !rawNameAttr && !fileExtRe.test(clean(rawNameText))) ? nameEl.querySelector('[title]') : null;
      let name = cleanBidi(clean(rawNameAttr || (titleChild && titleChild.getAttribute('title')) || rawNameText));
      const cells = Array.from(row.querySelectorAll('[role="gridcell"], [data-automationid="DetailsRowCell"]')).filter((c) => !nameEl || !c.contains(nameEl)).map((c) => cleanBidi(clean(c.textContent))).filter(Boolean);
      if (!name && cells.length > 0) name = cells[0];
      if (!name || name.length < 2 || name.length > 140 || ignoreRowRe.test(name) || junkFileRe.test(name) || seenNames.has(name.toLowerCase())) continue;
      seenNames.add(name.toLowerCase());
      added++;

      const linkEl = row.querySelector('a[href^="https://"]');
      const rowUrl = linkEl ? linkEl.href : location.href;
      const otherCells = cells.filter((c) => c !== name);
      const hasFolderIcon = Boolean(row.querySelector('[data-icon-name*="Folder" i], [aria-label*="Folder" i], [data-automationid*="folder" i], svg[class*="folder" i], img[src*="folder" i]'));
      const hasFileIcon = Boolean(row.querySelector('[data-icon-name*="PDF" i], [data-icon-name*="Doc" i], [data-icon-name*="Video" i], [aria-label*=".pdf" i], [aria-label*="pdf" i], img[alt*="pdf" i], img[src*="pdf" i]'));
      const looksLikeFile = !hasFolderIcon && (fileExtRe.test(name) || hasFileIcon);
      const looksLikeFolder = hasFolderIcon || (!looksLikeFile && !name.includes('.') && name.length <= 60);

      if (looksLikeFile) {
        const isSafeDomName = Boolean(name && !/[/\\?#\x00-\x1f\x7f]/.test(name) && name !== '.' && name !== '..');
        const derivedRel = (currentRelFolderB && isSafeDomName) ? (currentRelFolderB.replace(/\/+$/, '') + '/' + name) : '';
        const safeRelB = derivedRel.replace(/'/g, "''");
        const restValueUrlB = (siteUrlB && derivedRel)
          ? (siteUrlB + "/_api/web/GetFileByServerRelativePath(decodedurl='" + encodeURIComponent(safeRelB) + "')/$value")
          : '';
        const dlUrlB = isSpUrl(rowUrl) && rowUrl !== location.href
          ? rowUrl
          : ((siteUrlB && derivedRel) ? (siteUrlB + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(derivedRel)) : '');
        const viewUrlB = (isSpUrl(rowUrl) && rowUrl !== location.href)
          ? rowUrl
          : (derivedRel && originB ? (originB + derivedRel) : location.href);
        results.files.push({
          name,
          fileType: detectFileTypeDom(name),
          folder: bcParts.length ? bcParts.join(' / ') : (results.currentFolder || 'General'),
          folderPath: bcParts.length ? [...bcParts] : [results.currentFolder || 'General'],
          courseGuess: results.activeCourse,
          serverRelativeUrl: derivedRel,
          restValueUrl: restValueUrlB,
          downloadUrl: dlUrlB,
          viewUrl: viewUrlB,
          modifiedAt: otherCells[0] || '',
          modifiedBy: otherCells[1] || '',
        });
      } else if (looksLikeFolder) {
        results.folders.push(name);
        results.folderItems.push({
          name,
          modifiedAt: otherCells[0] || '',
          modifiedBy: otherCells[1] || '',
        });
        if (bcParts.length > 0) {
          const fPath = [...bcParts, name];
          results.discoveredFolders.push({
            folder: fPath.join(' / '),
            folderPath: fPath,
            modifiedAt: otherCells[0] || '',
            modifiedBy: otherCells[1] || '',
          });
        }
      }
    }
    return added;
  };
  collectVisibleRows();
  let scrollHost = null;
  const gridEl = document.querySelector('[role="grid"], [role="treegrid"], [data-automationid="DetailsRow"]');
  let anc = gridEl ? gridEl.parentElement : null;
  while (anc && anc !== document.body) {
    if (anc.scrollHeight > anc.clientHeight + 60) { scrollHost = anc; break; }
    anc = anc.parentElement;
  }
  if (!scrollHost) {
    scrollHost = document.querySelector('.ms-ScrollablePane--contentContainer, [data-is-scrollable="true"]');
  }
  if (scrollHost && scrollHost.scrollHeight > scrollHost.clientHeight + 60) {
    let staleSteps = 0;
    const stepPx = Math.max(320, Math.floor(scrollHost.clientHeight * 0.8));
    for (let si = 0; si < 12; si++) {
      const prevTop = scrollHost.scrollTop;
      scrollHost.scrollTop = Math.min(scrollHost.scrollHeight, prevTop + stepPx);
      if (scrollHost.scrollTop === prevTop) break;
      await new Promise((r) => setTimeout(r, 220));
      const addedNow = collectVisibleRows();
      if (addedNow === 0) {
        staleSteps++;
        if (staleSteps >= 2) break;
      } else {
        staleSteps = 0;
      }
    }
    try { scrollHost.scrollTop = 0; } catch {}
  }
  results.rowSignature = [...results.folders, ...results.files.map((f) => f.name)].sort().join('|').slice(0, 600);
  return results;
}

function clickSharedFolderInFrame(folderName) {
  const norm = (s) => String(s || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const target = norm(folderName);
  const rows = document.querySelectorAll('[role="row"], [data-automationid="DetailsRow"], [data-testid="list-row"], [data-automationid="list-row"]');
  for (const row of rows) {
    if (row.getAttribute('aria-rowindex') === '1' || row.querySelector('[role="columnheader"]')) continue;
    if (row.closest('[role="tablist"], [role="tree"], nav, [data-automationid*="breadcrumb" i]')) continue;
    const candidates = row.querySelectorAll('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [data-automationid*="LinkFilename" i], [role="rowheader"] button, [role="rowheader"] a, [role="rowheader"] [title], [role="rowheader"], [role="gridcell"] button, [role="gridcell"] a');
    for (const el of candidates) {
      const txt = norm(el.getAttribute('title') || el.textContent);
      if (txt !== target) continue;
      const clickTarget = (el.matches('button, a') ? el : el.querySelector('button, a')) || el;
      const rect = clickTarget.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      clickTarget.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickTarget.click();
      if (!clickTarget.matches('button, a')) {
        try { clickTarget.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); } catch {}
      }
      return { clicked: true };
    }
  }
  return { clicked: false };
}

function goBackToGeneralSharedInFrame() {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  for (const el of document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, [class*="breadcrumb"] a, nav[aria-label*="breadcrumb" i] button, button, a')) {
    const txt = norm(el.textContent);
    if (txt === 'general' || txt === 'عامة' || txt === 'documents' || txt === 'المستندات') {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.closest('[role="tablist"], [role="tree"]')) continue;
      el.click();
      return { clicked: true };
    }
  }
  return { clicked: false };
}

function navigateBackFromSharedFolder(parentLabel, isLeavingRootReplacement = false) {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const targetParent = norm(parentLabel);
  const bcEls = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, [class*="breadcrumb"] a, nav[aria-label*="breadcrumb" i] button, button[aria-label*="Documents" i]'));
  const elLabel = (el) => norm(el.textContent || el.getAttribute('aria-label') || '');
  const elAria = (el) => norm(el.getAttribute('aria-label') || '');
  if (targetParent) {
    for (const el of bcEls) {
      if (el.closest('[role="tablist"], [role="tree"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (elLabel(el) === targetParent || elAria(el) === targetParent || (targetParent === 'documents' && (elLabel(el) === 'المستندات' || elAria(el).includes('documents')))) {
        el.click();
        return { navigated: true, method: 'breadcrumb' };
      }
    }
  }
  if (isLeavingRootReplacement) {
    for (const el of bcEls) {
      if (el.closest('[role="tablist"], [role="tree"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const t = elLabel(el);
      const isRootDoc = t === 'documents' || t === 'المستندات';
      const isGeneral = t === 'general' || t === 'عامة';
      if (isRootDoc || (targetParent !== 'documents' && isGeneral)) {
        el.click();
        return { navigated: true, method: 'root_breadcrumb' };
      }
    }
  }
  const h = location.hostname.toLowerCase();
  const isSp = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(h) || h === 'onedrive.cloud.microsoft' || h === 'onedrive.live.com';
  if (isSp && history.length > 1) {
    try {
      history.back();
      return { navigated: true, method: 'history_back' };
    } catch {}
  }
  return { navigated: false, method: 'none' };
}
"""

    readme = (
        "Masar Auto-Sync Extension v4.1 (Desktop + Mobile Catalog Edition)\n"
        "=================================================================\n"
        "1. Open edge://extensions or chrome://extensions\n"
        "2. Enable 'Developer mode' -> 'Load unpacked' -> select this folder (or click Reload)\n"
        "3. Pin as a Side Panel (شريط جانبي) or run Smart Sync — multi-course sweeps now run in the background worker even if you close the popup!\n"
        "4. Scans General + academic sub-channels (Lectures, Labs, Sections, Tutorials, Sheets) across all courses.\n"
        "5. Preview & publish only NEW lectures/PDFs in safe size-bounded chunks to Masar's Central Admin Catalog (supports localhost:3000 & online HTTPS URLs).\n"
        "6. Admins also get a quick \"+ كتالوج\" button next to WhatsApp Web messages/PDFs in monitored college groups.\n"
    )

    return {
        "manifest.json": json.dumps(manifest, ensure_ascii=False, indent=2),
        "masar-config.json": json.dumps(default_config, ensure_ascii=False, indent=2),
        "background.js": background_js,
        "popup.html": popup_html,
        "popup.js": popup_js,
        "teams-scanners.js": teams_scanners_js,
        "teams-net-hook.js": teams_net_hook_js,
        "teams-content.js": teams_content_js,
        "whatsapp-blob-hook.js": whatsapp_blob_hook_js,
        "whatsapp-content.js": whatsapp_content_js,
        "README.txt": readme,
        **{icon_name: base64.b64decode(icon_b64) for icon_name, icon_b64 in _EXTENSION_ICONS_B64.items()},
    }


def write_unpacked_extension(target_dir: Path, app_url: str, sync_token: str, allowed_groups: list) -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    files = build_extension_files(app_url, sync_token, allowed_groups)
    for name, content in files.items():
        if isinstance(content, bytes):
            (target_dir / name).write_bytes(content)
        else:
            (target_dir / name).write_text(content, encoding="utf-8")
    return target_dir


def build_extension_zip_bytes(app_url: str, sync_token: str, allowed_groups: list) -> bytes:
    buf = io.BytesIO()
    files = build_extension_files(app_url, sync_token, allowed_groups)
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, content in files.items():
            data = content if isinstance(content, bytes) else content.encode("utf-8")
            zf.writestr(name, data)
    return buf.getvalue()
