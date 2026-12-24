(() => {
  const root = document.documentElement;
  root.classList.add('js');

  const revealSelector = '.tate .col, .rise';
  const reveal = () => {
    document.querySelectorAll(revealSelector).forEach((element) => element.classList.add('is-in'));
  };
  const revealFallback = window.setTimeout(reveal, 3000);

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const smallScreen = () => window.matchMedia('(max-width: 760px)').matches;
  const canObserve = 'IntersectionObserver' in window;
  const connection = navigator.connection;
  const slowConnection = ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
  const conserveData = slowConnection || !!connection?.saveData;
  const stillOnly = reduceMotion || conserveData || !canObserve;
  const formats = new Set();
  const scenes = [];
  let filmPlaying = false;

  function setupFormats() {
    const probe = document.createElement('video');
    const capabilities = navigator.mediaCapabilities;
    const candidates = [
      ['av1', 'video/mp4; codecs="av01.0.05M.10"'],
      ['hevc', 'video/mp4; codecs="hvc1.2.4.L93.B0"'],
    ];

    for (const [format, contentType] of candidates) {
      if (typeof probe.canPlayType !== 'function' || !probe.canPlayType(contentType)) continue;
      formats.add(format);
      if (typeof capabilities?.decodingInfo === 'function') checkDecoding(format, contentType);
    }
    formats.add('h264');

    async function checkDecoding(format, contentType) {
      try {
        const info = await capabilities.decodingInfo({
          type: 'file',
          video: { contentType, width: 1920, height: 1080, bitrate: 2500000, framerate: 24 },
        });
        if (info.supported !== true || info.smooth !== true) formats.delete(format);
      } catch {
        // Keep the canPlayType result when the extra check is unavailable.
      }
    }
  }

  function videoSource(video, onError) {
    let format;
    let base;

    function load(path) {
      if (format) return true;
      const next = formats.values().next().value;
      if (!next || !path) return false;
      base = path;
      format = next;
      video.src = `${base}.${format}.mp4`;
      return true;
    }

    function clear() {
      format = undefined;
      if (!video.hasAttribute('src')) return;
      video.removeAttribute('src');
      video.load();
    }

    video.addEventListener('error', () => {
      if (!format) return;
      // 通信が途切れただけの時は、重い形式へ替えずに、その場面だけ止まった絵にする
      if (video.error?.code === 2) {
        format = undefined;
        onError(false);
        return;
      }
      formats.delete(format);
      format = undefined;
      onError(load(base));
    });

    return { load, clear };
  }

  function mediaSource(video) {
    return smallScreen() ? video.dataset.srcSp : video.dataset.srcPc;
  }

  function updateScenes() {
    scenes.forEach((scene) => scene.update());
  }

  function setSceneStill(figure, frame) {
    const picture = figure.querySelector('picture');
    if (!picture) return;

    function change(element, attribute) {
      const original = element.getAttribute(attribute);
      if (!original) return;
      const next = original.replace(/_(start|end)\./g, `_${frame}.`);
      if (next !== original) element.setAttribute(attribute, next);
    }

    picture.querySelectorAll('source').forEach((source) => change(source, 'srcset'));
    const image = picture.querySelector('img');
    if (image) change(image, 'src');
  }

  function setupScenes() {
    const near = stillOnly ? null : new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        sceneByFigure.get(target).approach(isIntersecting);
      });
    }, { rootMargin: `${Math.max(700, Math.round(window.innerHeight * 1.2))}px 0px` });
    const visible = canObserve ? new IntersectionObserver((entries) => {
      entries.forEach((entry) => sceneByFigure.get(entry.target).observe(entry));
    }, { threshold: [0, 0.35, 0.45] }) : null;
    const sceneByFigure = new Map();

    document.querySelectorAll('.scene[data-scene]').forEach((figure) => {
      const video = figure.querySelector('video');
      if (!video) return;

      const replay = figure.querySelector('.replay');
      const name = figure.dataset.scene;
      const morning = figure.hasAttribute('data-morning');
      let state = 'idle';
      let loaded = false;
      let inView = false;
      let isNear = false;
      let ratio = 0;
      let attempt = 0;

      setSceneStill(figure, stillOnly ? 'end' : 'start');
      const source = stillOnly ? null : videoSource(video, retry);

      function showReplay(show) {
        if (replay) replay.hidden = !show;
      }

      function load() {
        if (state === 'failed') return false;
        if (loaded) return true;
        const suffix = smallScreen() ? '_sp' : '';
        video.muted = true;
        video.preload = 'auto';
        if (!source.load(`video/${name}${suffix}`)) {
          fail();
          return false;
        }
        loaded = true;
        video.load();
        return true;
      }

      function approach(arrived) {
        isNear = arrived;
        if (arrived) load();
        else release();
      }

      // 急いで通り過ぎた場面は、届ききっていない映像の受け取りを止める（この先の場面と建物の絵を待たせない）
      function release() {
        if (!loaded || isNear || inView || state !== 'idle') return;
        const { buffered, duration } = video;
        if (buffered?.length && buffered.end(buffered.length - 1) >= duration - 0.1) return;
        loaded = false;
        video.classList.remove('is-on');
        source.clear();
      }

      function stop() {
        if (state === 'idle' || state === 'failed') return;
        if (morning && root.classList.contains('is-asa')) return;
        attempt += 1;
        state = 'idle';
        video.pause();
        video.currentTime = 0;
        showReplay(false);
      }

      function fail() {
        if (state === 'failed') return;
        attempt += 1;
        state = 'failed';
        video.pause();
        video.classList.remove('is-on');
        setSceneStill(figure, 'end');
        source.clear();
        showReplay(false);
        if (morning && inView && ratio >= 0.35) root.classList.add('is-asa');
      }

      function retry(available) {
        if (!available) {
          fail();
          return;
        }
        const resume = inView && !filmPlaying && state !== 'idle';
        attempt += 1;
        state = 'idle';
        video.classList.remove('is-on');
        showReplay(false);
        video.load();
        if (resume) play();
        else update();
      }

      function play() {
        if (!load()) return;
        state = 'playing';
        const currentAttempt = ++attempt;
        showReplay(false);
        try {
          video.currentTime = 0;
          video.play().catch(() => {
            if (currentAttempt === attempt) fail();
          });
        } catch {
          fail();
        }
      }

      function update() {
        if (stillOnly || state === 'failed') return;
        if (!inView || filmPlaying) {
          if (!inView || state === 'playing') stop();
          return;
        }
        if (ratio >= 0.45 && state === 'idle') play();
      }

      function observe(entry) {
        inView = entry.isIntersecting && entry.intersectionRatio > 0;
        ratio = entry.intersectionRatio;
        if (morning) {
          const viewportBottom = entry.rootBounds?.bottom ?? window.innerHeight;
          if (!stillOnly && !inView && entry.boundingClientRect.top >= viewportBottom) {
            root.classList.remove('is-asa');
            if (state === 'ended' || state === 'playing') {
              attempt += 1;
              state = 'idle';
              video.pause();
              video.currentTime = 0;
            }
          } else if ((stillOnly || state === 'failed') && ratio >= 0.35) {
            root.classList.add('is-asa');
          }
        }
        update();
        if (!stillOnly) release();
      }

      if (!stillOnly) {
        video.addEventListener('playing', () => {
          if (state !== 'playing') return;
          video.classList.add('is-on');
          if (morning) root.classList.add('is-asa');
        });
        video.addEventListener('ended', () => {
          if (state !== 'playing' || !video.ended) return;
          state = 'ended';
          showReplay(true);
        });
        replay?.addEventListener('click', () => {
          if (inView && !filmPlaying && state === 'ended') play();
        });
      }

      if (morning && stillOnly) root.classList.add('is-asa');

      const scene = { approach, observe, update };
      sceneByFigure.set(figure, scene);
      scenes.push(scene);
      near?.observe(figure);
      if (!stillOnly || morning) visible?.observe(figure);
    });
  }

  function setupHero() {
    const video = document.querySelector('video.crane');
    if (!video || stillOnly) return;

    let attempt = 0;
    let timeout;

    function fail() {
      attempt += 1;
      video.classList.remove('is-on');
      source.clear();
    }

    const source = videoSource(video, (available) => {
      video.classList.remove('is-on');
      if (available) play();
      else fail();
    });

    function play() {
      const currentAttempt = ++attempt;
      try {
        video.play().catch(() => {
          if (currentAttempt === attempt) fail();
        });
      } catch {
        fail();
      }
    }

    function start() {
      window.removeEventListener('load', start);
      window.clearTimeout(timeout);
      if (window.scrollY > window.innerHeight) return;
      video.muted = true;
      if (source.load(mediaSource(video))) play();
    }

    video.addEventListener('playing', () => video.classList.add('is-on'));
    video.addEventListener('ended', () => video.classList.add('is-done'), { once: true });
    if (document.readyState === 'complete') start();
    else {
      window.addEventListener('load', start, { once: true });
      timeout = window.setTimeout(start, 4000);
    }
  }

  function setupFilm() {
    const film = document.querySelector('.film#film');
    const video = film?.querySelector('video');
    const button = film?.querySelector('.film-play');
    if (!video || !button) return;

    const filmPath = () => slowConnection ? video.dataset.srcSp : mediaSource(video);
    if (!filmPath()) return;

    let active = false;
    let attempt = 0;
    video.removeAttribute('src');
    video.load();
    video.controls = false;

    function setPlayback(playing) {
      if (filmPlaying === playing) return;
      filmPlaying = playing;
      updateScenes();
    }

    function reset(keepSource) {
      if (!active) {
        if (!keepSource) source.clear();
        return;
      }
      const restoreFocus = document.activeElement === video;
      active = false;
      attempt += 1;
      video.pause();
      if (keepSource) video.currentTime = 0;
      else source.clear();
      video.controls = false;
      film.classList.remove('is-playing');
      if (restoreFocus) button.focus({ preventScroll: true });
      setPlayback(false);
    }

    const source = videoSource(video, (available) => {
      attempt += 1;
      if (!available) reset(false);
      else if (filmPlaying) play(false);
    });

    function load() {
      if (video.preload !== 'metadata') video.preload = 'metadata';
      return source.load(filmPath());
    }

    function play(focusVideo) {
      if (!load()) return;
      const currentAttempt = ++attempt;
      if (!active) {
        active = true;
        video.controls = true;
        film.classList.add('is-playing');
      }
      video.muted = false;
      setPlayback(true);
      try {
        video.play().catch(() => {
          if (currentAttempt === attempt) reset(false);
        });
        if (focusVideo) video.focus({ preventScroll: true });
      } catch {
        reset(false);
      }
    }

    video.addEventListener('playing', () => {
      if (active) setPlayback(true);
    });
    video.addEventListener('pause', () => {
      if (active && video.paused && !video.error) setPlayback(false);
    });
    video.addEventListener('ended', () => reset(true));
    button.addEventListener('click', () => play(true));

    document.querySelectorAll('a[data-play-film]').forEach((link) => {
      link.addEventListener('click', (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey ||
            event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        play(true);
        if (reduceMotion) {
          const previous = root.style.scrollBehavior;
          root.style.scrollBehavior = 'auto';
          film.scrollIntoView({ behavior: 'auto' });
          root.style.scrollBehavior = previous;
        } else {
          film.scrollIntoView({ behavior: 'smooth' });
        }
      });
    });

    if (canObserve && !conserveData) {
      const near = new IntersectionObserver((entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        load();
        near.disconnect();
      }, { rootMargin: '300px 0px' });
      near.observe(button);
    }
  }

  function setupHeadings() {
    document.querySelectorAll('.tate').forEach((heading) => {
      heading.querySelectorAll('.col').forEach((column, index) => {
        column.style.setProperty('--i', index);
      });
    });
    if (reduceMotion || !canObserve) {
      reveal();
      return;
    }

    const pending = new Set();
    let frame = 0;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting, boundingClientRect }) => {
        if (isIntersecting || boundingClientRect.bottom <= 0) show(target);
      });
    }, { threshold: 0, rootMargin: '0px 0px -4% 0px' });

    function show(element) {
      element.classList.add('is-in');
      observer.unobserve(element);
      pending.delete(element);
      if (!pending.size) window.removeEventListener('scroll', checkPassed);
    }

    // A jump can move an element from below to above without an intersection event.
    function checkPassed() {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        pending.forEach((element) => {
          if (element.getBoundingClientRect().bottom <= 0) show(element);
        });
      });
    }

    document.querySelectorAll(revealSelector).forEach((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.bottom <= 0 || (rect.top < window.innerHeight &&
          rect.right > 0 && rect.left < window.innerWidth)) {
        element.classList.add('is-in');
      } else {
        pending.add(element);
        observer.observe(element);
      }
    });
    if (pending.size) window.addEventListener('scroll', checkPassed, { passive: true });
  }

  function setupHeader() {
    const header = document.querySelector('header.site');
    if (!header) return;

    const daySections = [...document.querySelectorAll('[data-tone="day"]')];
    const morningSections = [...document.querySelectorAll('[data-tone="morning"]')];
    let frame = 0;
    function paint() {
      frame = 0;
      const rect = header.getBoundingClientRect();
      const line = (rect.top + rect.bottom) / 2;
      const under = (section) => {
        const sectionRect = section.getBoundingClientRect();
        return sectionRect.top <= line && sectionRect.bottom > line;
      };
      header.classList.toggle('on-day', daySections.some(under));
      // 朝の場面の上では、明るくなってから（html.is-asa）帯の色が替わる
      header.classList.toggle('on-morning', morningSections.some(under));
      header.classList.toggle('is-stuck', window.scrollY >= 40);
    }
    function schedulePaint() {
      if (!frame) frame = window.requestAnimationFrame(paint);
    }
    window.addEventListener('scroll', schedulePaint, { passive: true });
    window.addEventListener('resize', schedulePaint);
    paint();

    const menu = header.querySelector('.menu[aria-controls]');
    const nav = menu && document.getElementById(menu.getAttribute('aria-controls'));
    if (!nav) return;

    let open = false;
    function setOpen(next) {
      open = next;
      menu.setAttribute('aria-expanded', String(open));
      header.classList.toggle('is-menu-open', open);
      if (open) nav.querySelector('a[href]')?.focus({ preventScroll: true });
      else menu.focus({ preventScroll: true });
    }
    menu.addEventListener('click', () => setOpen(!open));
    document.addEventListener('keydown', (event) => {
      if (!open || event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
    });
    document.addEventListener('click', (event) => {
      if (!open || menu.contains(event.target)) return;
      if (!nav.contains(event.target) || event.target.closest('a[href]')) setOpen(false);
    });
  }

  function setupConsultation() {
    const form = document.querySelector('form.omoi');
    if (!form) return;

    const lineLinks = document.querySelectorAll('a.js-line');
    const mailLinks = document.querySelectorAll('a.js-mail');
    const status = form.querySelector('.omoi-now') || document.querySelector('.omoi-now');
    const userAgent = navigator.userAgent;
    const mobile = /iPhone|iPad|iPod|Android/i.test(userAgent) ||
      (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1);

    function update() {
      const selected = [...form.querySelectorAll('input[type="checkbox"][name="omoi"]:checked')]
        .map((input) => input.value).join('、');
      const message = '建築会社のAI導入支援のページを見ました。初回1時間の無料相談をお願いします。' +
        (selected ? `\n\n手間のかかっている仕事：${selected}` : '') + '\n\n会社名：\nお名前：';
      const subject = encodeURIComponent('【AI導入の無料相談】');
      const mailBody = encodeURIComponent(message + '\nご連絡先：');

      lineLinks.forEach((link) => {
        if (mobile) {
          link.href = `https://line.me/R/oaMessage/%40081vxlll/?${encodeURIComponent(message)}`;
          link.removeAttribute('target');
        } else {
          link.href = 'https://lin.ee/nRrW3lW';
          link.target = '_blank';
          link.relList.add('noopener');
        }
      });
      mailLinks.forEach((link) => {
        link.href = `mailto:contact@stc-produce.com?subject=${subject}&body=${mailBody}`;
      });
      if (status) status.textContent = selected ? `${mobile ? '下のボタン' : '「メールで相談する」'}を押すと、「${selected}」が文章に入ります。` : '';
    }

    form.addEventListener('change', update);
    form.addEventListener('submit', (event) => event.preventDefault());
    window.addEventListener('pageshow', update);
    update();
  }

  function setupBuilding() {
    const building = document.querySelector('.tatemono');
    if (!building) return;
    if (canObserve) {
      const near = new IntersectionObserver((entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        building.classList.add('is-near');
        near.unobserve(building);
      }, { rootMargin: '6000px 0px' });
      near.observe(building);
    } else {
      building.classList.add('is-near');
    }

    const [top, middle, base] = building.querySelectorAll('span');
    let frame = 0;
    function fit() {
      frame = 0;
      const floors = middle.getBoundingClientRect().width * 676 / 1160;
      if (!floors || smallScreen()) return;
      const air = building.clientWidth * .03;
      const room = building.clientHeight - top.offsetHeight - base.offsetHeight - air;
      building.style.setProperty('--n', Math.max(1, Math.floor(room / floors)));
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(fit);
    };
    if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(building);
    else window.addEventListener('resize', schedule);
    fit();
  }

  setupFormats();
  setupScenes();
  setupFilm();
  setupHeadings();
  setupBuilding();
  setupHero();
  setupHeader();
  setupConsultation();
  window.clearTimeout(revealFallback);
})();
