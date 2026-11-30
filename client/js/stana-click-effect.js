const svgNamespace = 'http://www.w3.org/2000/svg';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const stanaControlSelector = '#open-subject-dialog[data-stana-effect], .start-action > [data-stana-effect]';

const ringPathData = 'M50,24.188c-14.255,0-25.812,11.557-25.812,25.812 c0,14.255,11.557,25.812,25.812,25.812c14.255 0,25.812-11.558,25.812-25.812C75.812,35.745,64.255,24.188,50,24.188z M50,64.75 c-8.146,0-14.749-6.604-14.749-14.75c0-8.146,6.603-14.749,14.749-14.749c8.146,0,14.75,6.603,14.75,14.749 C64.75,58.146,58.146,64.75,50,64.75z';
const rayCoordinates = [
    [50, 89.75, 50, 75.75],
    [84.844, 70.132, 72.191, 62.828],
    [84.844, 29.956, 72.193, 37.259],
    [50, 9.25, 50, 24.25],
    [15.243, 70.132, 27.894, 62.829],
    [15.243, 29.956, 27.893, 37.258],
];
let clipPathSequence = 0;

function createStanaHelper(control) {
    const helper = document.createElement('span');
    helper.className = 'stana-click-effect__helper';
    helper.setAttribute('aria-hidden', 'true');

    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('focusable', 'false');

    const clipId = `stana-clip-${++clipPathSequence}`;
    const defs = document.createElementNS(svgNamespace, 'defs');
    const clipPath = document.createElementNS(svgNamespace, 'clipPath');
    clipPath.setAttribute('id', clipId);

    const ring = document.createElementNS(svgNamespace, 'path');
    ring.classList.add('stana-click-effect__ring');
    ring.setAttribute('d', ringPathData);
    clipPath.append(ring);
    defs.append(clipPath);

    const rays = document.createElementNS(svgNamespace, 'g');
    rays.setAttribute('clip-path', `url(#${clipId})`);
    for (const [x1, y1, x2, y2] of rayCoordinates) {
        const line = document.createElementNS(svgNamespace, 'line');
        line.setAttribute('x1', x1);
        line.setAttribute('y1', y1);
        line.setAttribute('x2', x2);
        line.setAttribute('y2', y2);
        rays.append(line);
    }

    svg.append(defs, rays);
    helper.append(svg);
    control.classList.add('stana-click-effect');
    control.append(helper);
    return helper;
}

function playStanaEffect(control) {
    if (reducedMotion.matches || control.disabled) return;

    const helper = control.querySelector(':scope > .stana-click-effect__helper')
        || createStanaHelper(control);

    control.classList.remove('is-stana-clicking');
    // Reading layout between class changes restarts the animation on repeated clicks.
    void control.offsetWidth;
    control.classList.add('is-stana-clicking');

    return helper;
}

document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const control = event.target.closest(stanaControlSelector);
    if (control) playStanaEffect(control);
});

document.addEventListener('animationend', (event) => {
    if (event.animationName !== 'stana-helper-fade') return;
    if (!(event.target instanceof Element) || !event.target.matches('.stana-click-effect__helper')) return;
    event.target.parentElement?.classList.remove('is-stana-clicking');
});

reducedMotion.addEventListener('change', (event) => {
    if (!event.matches) return;
    document.querySelectorAll('.stana-click-effect.is-stana-clicking')
        .forEach((control) => control.classList.remove('is-stana-clicking'));
});
