"""
ml/nn.py — многозадачная нейросеть на чистом NumPy (без sklearn/PyTorch).

Устройство:
  вход (16 признаков) → общий слой 32 (Swish) → общий слой 16 (Swish) → две «головы» (сигмоида):
    cvd10      — риск смерти от ССЗ за 10 лет;
    undx_diab  — вероятность недиагностированного диабета сейчас.

Отличия от первой версии (neural_network.py):
  * маски меток: у каждой строки может быть известна только одна из двух меток
    (диабет считаем по всем циклам NHANES, смертность — только по 1999–2008);
  * ансамбль из нескольких сетей с разными seed — усреднение снижает разброс;
  * всё, что нужно для работы в браузере, экспортируется в JSON (to_dict).
"""
from __future__ import annotations

import numpy as np


def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -50, 50)))


def swish(x):
    return x * sigmoid(x)


def swish_grad(x):
    s = sigmoid(x)
    return s + x * s * (1.0 - s)


class MaskedMultiTaskNet:
    def __init__(self, n_in: int, hidden=(32, 16), heads=("cvd10", "undx_diab"),
                 dropout=0.15, l2=3e-4, lr=2e-3, seed=0):
        self.rng = np.random.default_rng(seed)
        self.hidden, self.heads = list(hidden), list(heads)
        self.dropout, self.l2, self.lr = dropout, l2, lr
        sizes = [n_in] + self.hidden
        self.W = [self.rng.normal(0, np.sqrt(2.0 / a), (a, b)) for a, b in zip(sizes[:-1], sizes[1:])]
        self.b = [np.zeros(b) for b in sizes[1:]]
        self.Wh = {h: self.rng.normal(0, np.sqrt(1.0 / sizes[-1]), sizes[-1]) for h in self.heads}
        self.bh = {h: 0.0 for h in self.heads}
        self._adam = {}
        self.t = 0

    # ---------- прямой проход ----------
    def forward(self, X, training=False):
        A, cache = X, []
        for W, b in zip(self.W, self.b):
            Z = A @ W + b
            A_new = swish(Z)
            mask = None
            if training and self.dropout > 0:
                mask = (self.rng.random(A_new.shape) > self.dropout) / (1 - self.dropout)
                A_new = A_new * mask
            cache.append((A, Z, mask))
            A = A_new
        logits = {h: A @ self.Wh[h] + self.bh[h] for h in self.heads}
        return logits, A, cache

    def predict(self, X):
        logits, _, _ = self.forward(X)
        return {h: sigmoid(z) for h, z in logits.items()}

    # ---------- обучение ----------
    def _step(self, name, param, grad):
        m, v = self._adam.get(name, (np.zeros_like(param), np.zeros_like(param)))
        m = 0.9 * m + 0.1 * grad
        v = 0.999 * v + 0.001 * grad ** 2
        self._adam[name] = (m, v)
        mh, vh = m / (1 - 0.9 ** self.t), v / (1 - 0.999 ** self.t)
        return param - self.lr * mh / (np.sqrt(vh) + 1e-8)

    def train_batch(self, X, Y: dict, M: dict, head_w: dict):
        """Y[h] — метки, M[h] — маска (1 = метка известна). Потеря BCE только по известным."""
        self.t += 1
        logits, H, cache = self.forward(X, training=True)
        dH = np.zeros_like(H)
        for h in self.heads:
            n = max(M[h].sum(), 1.0)
            dz = (sigmoid(logits[h]) - Y[h]) * M[h] * head_w[h] / n
            gW = H.T @ dz + self.l2 * self.Wh[h]
            gb = dz.sum()
            dH += np.outer(dz, self.Wh[h])
            self.Wh[h] = self._step(f"Wh{h}", self.Wh[h], gW)
            self.bh[h] = float(self._step(f"bh{h}", np.array(self.bh[h]), np.array(gb)))
        dA = dH
        for i in reversed(range(len(self.W))):
            A_prev, Z, mask = cache[i]
            if mask is not None:
                dA = dA * mask
            dZ = dA * swish_grad(Z)
            gW = A_prev.T @ dZ + self.l2 * self.W[i]
            gb = dZ.sum(axis=0)
            dA = dZ @ self.W[i].T
            self.W[i] = self._step(f"W{i}", self.W[i], gW)
            self.b[i] = self._step(f"b{i}", self.b[i], gb)

    def loss(self, X, Y, M):
        P = self.predict(X)
        out = {}
        for h in self.heads:
            p = np.clip(P[h], 1e-7, 1 - 1e-7)
            m = M[h].astype(bool)
            out[h] = float(-np.mean(Y[h][m] * np.log(p[m]) + (1 - Y[h][m]) * np.log(1 - p[m])))
        return out

    def to_dict(self):
        return {"W": [w.tolist() for w in self.W], "b": [b.tolist() for b in self.b],
                "Wh": {h: w.tolist() for h, w in self.Wh.items()}, "bh": dict(self.bh)}


def fit(X_tr, Y_tr, M_tr, X_va, Y_va, M_va, seed, epochs=300, batch=256, patience=25,
        head_w=None, augment=None, **kw):
    """Обучение с ранней остановкой по сумме валидационных потерь. Возвращает лучшую сеть."""
    import copy
    head_w = head_w or {h: 1.0 for h in Y_tr}
    kw.setdefault("heads", tuple(Y_tr))
    net = MaskedMultiTaskNet(X_tr.shape[1], seed=seed, **kw)
    rng = np.random.default_rng(seed + 1000)
    best, best_loss, wait = None, np.inf, 0
    for ep in range(epochs):
        idx = rng.permutation(len(X_tr))
        for s in range(0, len(idx), batch):
            j = idx[s:s + batch]
            Xb = augment(X_tr[j], rng) if augment else X_tr[j]
            net.train_batch(Xb, {h: Y_tr[h][j] for h in Y_tr}, {h: M_tr[h][j] for h in M_tr}, head_w)
        vl = net.loss(X_va, Y_va, M_va)
        total = sum(head_w[h] * vl[h] for h in vl)
        if total < best_loss - 1e-5:
            best, best_loss, wait = copy.deepcopy(net), total, 0
        else:
            wait += 1
            if wait >= patience:
                break
    best._adam = {}
    return best, ep + 1
