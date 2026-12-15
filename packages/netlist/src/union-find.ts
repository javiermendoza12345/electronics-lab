/** Union-find con compresión de caminos y unión por rango. */
export class UnionFind<K> {
  readonly #parent = new Map<K, K>();
  readonly #rank = new Map<K, number>();

  add(key: K): void {
    if (!this.#parent.has(key)) {
      this.#parent.set(key, key);
      this.#rank.set(key, 0);
    }
  }

  find(key: K): K {
    this.add(key);
    let root = key;
    while (this.#parent.get(root) !== root) root = this.#parent.get(root) as K;
    let node = key;
    while (node !== root) {
      const next = this.#parent.get(node) as K;
      this.#parent.set(node, root);
      node = next;
    }
    return root;
  }

  union(a: K, b: K): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    const rankA = this.#rank.get(ra) ?? 0;
    const rankB = this.#rank.get(rb) ?? 0;
    if (rankA < rankB) this.#parent.set(ra, rb);
    else if (rankA > rankB) this.#parent.set(rb, ra);
    else {
      this.#parent.set(rb, ra);
      this.#rank.set(ra, rankA + 1);
    }
  }

  keys(): IterableIterator<K> {
    return this.#parent.keys();
  }
}
