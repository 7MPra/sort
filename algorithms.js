(function (root) {
  'use strict';

  const ALGORITHMS = [
    { id: 'quick', name: 'クイックソート' },
    { id: 'merge', name: 'マージソート' },
    { id: 'heap', name: 'ヒープソート' },
    { id: 'shell', name: 'シェルソート' },
    { id: 'insertion', name: '挿入ソート' },
    { id: 'selection', name: '選択ソート' },
    { id: 'bubble', name: 'バブルソート' },
    { id: 'cocktail', name: 'シェーカーソート' },
    { id: 'comb', name: 'コムソート' },
    { id: 'gnome', name: 'ノームソート' },
    { id: 'radix', name: '基数ソート' },
    { id: 'bogo', name: 'ボゴソート' },
  ];

  /**
   * 初期配列を作成（パターン指定）
   */
  function createInitialArray(count, pattern = 'random') {
    const arr = Array.from({ length: count }, (_, i) => i);

    if (pattern === 'reverse') {
      arr.reverse();
      return arr;
    }

    if (pattern === 'nearly') {
      const swaps = Math.max(2, Math.floor(count * 0.2));
      for (let k = 0; k < swaps; k++) {
        const i = Math.floor(Math.random() * count);
        const offset = Math.floor(Math.random() * 5) - 2;
        const j = Math.max(0, Math.min(count - 1, i + offset));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      if (isSorted(arr) && count > 1) {
        [arr[0], arr[1]] = [arr[1], arr[0]];
      }
      return arr;
    }

    if (pattern === 'sawtooth') {
      const out = [];
      const waves = Math.min(4, Math.max(2, Math.floor(count / 8)));
      for (let w = 0; w < waves; w++) {
        for (let i = w; i < count; i += waves) {
          out.push(i);
        }
      }
      return out;
    }

    // random (Fisher-Yates)
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    if (isSorted(arr) && count > 1) {
      [arr[0], arr[count - 1]] = [arr[count - 1], arr[0]];
    }
    return arr;
  }

  function isSorted(arr) {
    for (let i = 1; i < arr.length; i++) {
      if (arr[i - 1] > arr[i]) return false;
    }
    return true;
  }

  /**
   * ソート操作ステップを生成
   * step format:
   * - { t: 'c', a: idx1, b: idx2 }          compare
   * - { t: 's', a: idx1, b: idx2 }          swap
   * - { t: 'w', a: idx, v: value, b?: src } write value v at index a
   */
  function generateSortSteps(algorithmId, initialArray, options = {}) {
    const includeCompare = options.includeCompare !== false;
    const arr = initialArray.slice();
    const n = arr.length;
    const steps = [];

    const compare = (a, b) => {
      if (includeCompare) {
        steps.push({ t: 'c', a, b });
      }
      return arr[a] - arr[b];
    };

    const swap = (a, b) => {
      if (a === b) return;
      const tmp = arr[a];
      arr[a] = arr[b];
      arr[b] = tmp;
      steps.push({ t: 's', a, b });
    };

    const write = (a, v, b = -1) => {
      arr[a] = v;
      steps.push({ t: 'w', a, v, b });
    };

    switch (algorithmId) {
      case 'bubble': {
        for (let i = 0; i < n - 1; i++) {
          let swapped = false;
          for (let j = 0; j < n - 1 - i; j++) {
            if (compare(j, j + 1) > 0) {
              swap(j, j + 1);
              swapped = true;
            }
          }
          if (!swapped) break;
        }
        break;
      }

      case 'cocktail': {
        let start = 0;
        let end = n - 1;
        let swapped = true;
        while (swapped) {
          swapped = false;
          for (let i = start; i < end; i++) {
            if (compare(i, i + 1) > 0) {
              swap(i, i + 1);
              swapped = true;
            }
          }
          if (!swapped) break;
          swapped = false;
          end--;
          for (let i = end - 1; i >= start; i--) {
            if (compare(i, i + 1) > 0) {
              swap(i, i + 1);
              swapped = true;
            }
          }
          start++;
        }
        break;
      }

      case 'selection': {
        for (let i = 0; i < n - 1; i++) {
          let minIdx = i;
          for (let j = i + 1; j < n; j++) {
            if (compare(j, minIdx) < 0) {
              minIdx = j;
            }
          }
          if (minIdx !== i) {
            swap(i, minIdx);
          }
        }
        break;
      }

      case 'insertion': {
        for (let i = 1; i < n; i++) {
          let j = i;
          while (j > 0 && compare(j - 1, j) > 0) {
            swap(j - 1, j);
            j--;
          }
        }
        break;
      }

      case 'shell': {
        // Ciura gap sequence extended
        const ciura = [701, 301, 132, 57, 23, 10, 4, 1];
        const gaps = ciura.filter((g) => g < n);
        if (gaps.length === 0 || gaps[gaps.length - 1] !== 1) {
          gaps.push(1);
        }
        for (const gap of gaps) {
          for (let i = gap; i < n; i++) {
            let j = i;
            while (j >= gap && compare(j - gap, j) > 0) {
              swap(j - gap, j);
              j -= gap;
            }
          }
        }
        break;
      }

      case 'quick': {
        const quickSort = (lo, hi) => {
          if (lo >= hi) return;
          // Median-of-three pivot choice for balanced visual & avoiding worst-case
          const mid = (lo + hi) >> 1;
          if (compare(mid, lo) < 0) swap(lo, mid);
          if (compare(hi, lo) < 0) swap(lo, hi);
          if (compare(mid, hi) < 0) swap(mid, hi);

          const pivotIdx = hi;
          let i = lo;
          for (let j = lo; j < hi; j++) {
            if (compare(j, pivotIdx) < 0) {
              swap(i, j);
              i++;
            }
          }
          swap(i, hi);
          quickSort(lo, i - 1);
          quickSort(i + 1, hi);
        };
        quickSort(0, n - 1);
        break;
      }

      case 'merge': {
        const aux = new Array(n);
        const mergeSort = (lo, hi) => {
          if (lo >= hi) return;
          const mid = (lo + hi) >> 1;
          mergeSort(lo, mid);
          mergeSort(mid + 1, hi);

          for (let k = lo; k <= hi; k++) {
            aux[k] = arr[k];
          }
          let i = lo;
          let j = mid + 1;
          for (let k = lo; k <= hi; k++) {
            if (i > mid) {
              write(k, aux[j], j);
              j++;
            } else if (j > hi) {
              write(k, aux[i], i);
              i++;
            } else {
              if (includeCompare) {
                steps.push({ t: 'c', a: i, b: j });
              }
              if (aux[i] <= aux[j]) {
                write(k, aux[i], i);
                i++;
              } else {
                write(k, aux[j], j);
                j++;
              }
            }
          }
        };
        mergeSort(0, n - 1);
        break;
      }

      case 'heap': {
        const siftDown = (start, end) => {
          let root = start;
          while (root * 2 + 1 <= end) {
            let child = root * 2 + 1;
            let swapIdx = root;
            if (compare(swapIdx, child) < 0) {
              swapIdx = child;
            }
            if (child + 1 <= end && compare(swapIdx, child + 1) < 0) {
              swapIdx = child + 1;
            }
            if (swapIdx === root) return;
            swap(root, swapIdx);
            root = swapIdx;
          }
        };
        for (let start = Math.floor((n - 2) / 2); start >= 0; start--) {
          siftDown(start, n - 1);
        }
        for (let end = n - 1; end > 0; end--) {
          swap(0, end);
          siftDown(0, end - 1);
        }
        break;
      }

      case 'comb': {
        let gap = n;
        const shrink = 1.3;
        let sorted = false;
        while (!sorted) {
          gap = Math.floor(gap / shrink);
          if (gap <= 1) {
            gap = 1;
            sorted = true;
          }
          for (let i = 0; i + gap < n; i++) {
            if (compare(i, i + gap) > 0) {
              swap(i, i + gap);
              sorted = false;
            }
          }
        }
        break;
      }

      case 'gnome': {
        let pos = 0;
        while (pos < n) {
          if (pos === 0 || compare(pos, pos - 1) >= 0) {
            pos++;
          } else {
            swap(pos, pos - 1);
            pos--;
          }
        }
        break;
      }

      case 'radix': {
        const base = 4;
        let maxVal = 0;
        for (let i = 0; i < n; i++) {
          if (arr[i] > maxVal) maxVal = arr[i];
        }
        for (let exp = 1; Math.floor(maxVal / exp) > 0; exp *= base) {
          const buckets = Array.from({ length: base }, () => []);
          for (let i = 0; i < n; i++) {
            if (includeCompare) {
              steps.push({ t: 'c', a: i, b: i });
            }
            const digit = Math.floor(arr[i] / exp) % base;
            buckets[digit].push(arr[i]);
          }
          let idx = 0;
          for (let d = 0; d < base; d++) {
            for (const val of buckets[d]) {
              write(idx, val, idx);
              idx++;
            }
          }
        }
        break;
      }

      case 'bogo': {
        const maxSteps = 3000;
        let guard = 0;
        while (!isSorted(arr) && steps.length < maxSteps && guard < 10000) {
          guard++;
          for (let i = n - 1; i > 0 && steps.length < maxSteps; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            if (i !== j) {
              swap(i, j);
            }
          }
          // check step
          for (let i = 0; i < n - 1 && steps.length < maxSteps; i++) {
            if (compare(i, i + 1) > 0) break;
          }
        }
        break;
      }

      default:
        throw new Error(`Unknown algorithm: ${algorithmId}`);
    }

    return {
      steps,
      finalArray: arr,
      sorted: isSorted(arr),
    };
  }

  const api = {
    ALGORITHMS,
    createInitialArray,
    generateSortSteps,
    isSorted,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SortAlgorithms = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
