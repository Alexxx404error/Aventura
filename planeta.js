(() => {
  const canvas = document.getElementById("planeta-canvas");
  const estadoPlaneta = document.getElementById("estado-planeta");
  const contadorPlaneta = document.getElementById("planeta-contador");
  const menuInicio = document.getElementById("menu-inicio");
  const paradas = Array.from(document.querySelectorAll(".relato-parada"));
  const mallas = window.earthMeshes;

  function mostrarError(mensaje) {
    estadoPlaneta.textContent = mensaje;
    estadoPlaneta.hidden = false;
    console.error(mensaje);
  }

  if (!canvas || !estadoPlaneta || !contadorPlaneta || !menuInicio || paradas.length < 2) {
    console.error("No se pudo inicializar el selector del planeta: falta contenido requerido.");
    return;
  }

  if (!mallas || !mallas.earth || !mallas.clouds || !mallas.atmo) {
    mostrarError("No se pudo cargar la geometría del planeta.");
    return;
  }

  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    powerPreference: "high-performance"
  });

  if (!gl) {
    mostrarError("Este navegador no permite mostrar el planeta 3D.");
    return;
  }

  const vertexSource = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aUv;
    uniform mat4 uProjection;
    uniform mat4 uModelView;
    varying vec3 vNormal;
    varying vec3 vPosition;
    varying vec2 vUv;

    void main() {
      vec4 position = uModelView * vec4(aPosition, 1.0);
      vPosition = position.xyz;
      vNormal = normalize(mat3(uModelView) * aNormal);
      vUv = aUv;
      gl_Position = uProjection * position;
    }
  `;

  const earthFragmentSource = `
    precision mediump float;
    uniform sampler2D uAlbedo;
    uniform sampler2D uNightLights;
    varying vec3 vNormal;
    varying vec2 vUv;

    void main() {
      vec3 normal = normalize(vNormal);
      vec3 lightDirection = normalize(vec3(-0.48, 0.26, 0.84));
      float light = dot(normal, lightDirection);
      float daylight = smoothstep(-0.12, 0.2, light);
      vec3 surface = texture2D(uAlbedo, vUv).rgb;
      float cityLights = texture2D(uNightLights, vUv).r;
      vec3 dayColor = surface * (0.18 + 0.95 * max(light, 0.0));
      vec3 nightColor = vec3(1.0, 0.54, 0.25) * cityLights * (1.0 - daylight) * 0.9;
      gl_FragColor = vec4(dayColor + nightColor, 1.0);
    }
  `;

  const cloudsFragmentSource = `
    precision mediump float;
    uniform sampler2D uClouds;
    varying vec3 vNormal;
    varying vec2 vUv;

    void main() {
      vec3 normal = normalize(vNormal);
      vec3 lightDirection = normalize(vec3(-0.48, 0.26, 0.84));
      float light = max(dot(normal, lightDirection), 0.0);
      vec3 cloud = texture2D(uClouds, vUv).rgb;
      float density = smoothstep(0.28, 0.78, dot(cloud, vec3(0.299, 0.587, 0.114)));
      float alpha = density * (0.15 + 0.34 * light);
      gl_FragColor = vec4(vec3(0.82, 0.9, 1.0) * (0.42 + 0.58 * light), alpha);
    }
  `;

  const atmosphereFragmentSource = `
    precision mediump float;
    varying vec3 vNormal;
    varying vec3 vPosition;

    void main() {
      vec3 normal = normalize(vNormal);
      vec3 viewDirection = normalize(-vPosition);
      float rim = pow(1.0 - max(dot(normal, viewDirection), 0.0), 2.3);
      gl_FragColor = vec4(0.28, 0.58, 0.92, rim * 0.58);
    }
  `;

  function compilarShader(tipo, codigo) {
    const shader = gl.createShader(tipo);
    if (!shader) {
      mostrarError("No se pudo iniciar el renderizado del planeta.");
      return null;
    }

    gl.shaderSource(shader, codigo);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      mostrarError(`Error al preparar el planeta 3D: ${error || "shader no válido"}`);
      return null;
    }
    return shader;
  }

  function crearPrograma(fragmentSource) {
    const vertexShader = compilarShader(gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = compilarShader(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertexShader || !fragmentShader) return null;

    const program = gl.createProgram();
    if (!program) {
      mostrarError("No se pudo crear el renderizado del planeta.");
      return null;
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      mostrarError(`Error al enlazar el planeta 3D: ${error || "programa no válido"}`);
      return null;
    }
    return program;
  }

  const earthProgram = crearPrograma(earthFragmentSource);
  const cloudsProgram = crearPrograma(cloudsFragmentSource);
  const atmosphereProgram = crearPrograma(atmosphereFragmentSource);
  if (!earthProgram || !cloudsProgram || !atmosphereProgram) return;

  function crearMalla(datos) {
    if (!datos.positions.length || datos.positions.length % 9 !== 0 ||
        datos.normals.length !== datos.positions.length ||
        datos.uvs.length !== datos.positions.length / 3 * 2) {
      mostrarError("La geometría del planeta está incompleta.");
      return null;
    }

    const positionBuffer = gl.createBuffer();
    const normalBuffer = gl.createBuffer();
    const uvBuffer = gl.createBuffer();
    if (!positionBuffer || !normalBuffer || !uvBuffer) {
      mostrarError("No se pudo reservar memoria para el planeta 3D.");
      return null;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(datos.positions), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(datos.normals), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(datos.uvs), gl.STATIC_DRAW);

    return {
      count: datos.positions.length / 3,
      positionBuffer,
      normalBuffer,
      uvBuffer
    };
  }

  const earthMesh = crearMalla(mallas.earth);
  const cloudsMesh = crearMalla(mallas.clouds);
  const atmosphereMesh = crearMalla(mallas.atmo);
  if (!earthMesh || !cloudsMesh || !atmosphereMesh) return;

  const meshToGeographic = new Float32Array([
    -0.447552, 0.242174, -0.860842, 0,
    0.781216, -0.362594, -0.508160, 0,
    0.435199, 0.899932, 0.026910, 0,
    0, 0, 0, 1
  ]);
  const firstStoryLatitude = 40.4168 * Math.PI / 180;
  const firstStoryLongitude = -3.7038 * Math.PI / 180;

  const textures = {};
  let loadedTextures = 0;
  let failedTexture = false;
  const textureFiles = {
    albedo: "assets/earth/earth-albedo.jpg",
    nightLights: "assets/earth/night-lights.jpg",
    clouds: "assets/earth/clouds.jpg"
  };

  function cargarTextura(name, path) {
    const texture = gl.createTexture();
    const image = new Image();
    if (!texture) {
      failedTexture = true;
      mostrarError("No se pudo reservar memoria para las texturas del planeta.");
      return;
    }

    image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      textures[name] = texture;
      loadedTextures++;
      if (loadedTextures === Object.keys(textureFiles).length) dibujar();
    };

    image.onerror = () => {
      failedTexture = true;
      mostrarError(`No se pudo cargar la textura "${path}".`);
    };

    image.src = path;
  }

  Object.entries(textureFiles).forEach(([name, path]) => cargarTextura(name, path));

  function multiplicarMatrices(a, b) {
    const result = new Float32Array(16);
    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < 4; row++) {
        result[column * 4 + row] =
          a[row] * b[column * 4] +
          a[4 + row] * b[column * 4 + 1] +
          a[8 + row] * b[column * 4 + 2] +
          a[12 + row] * b[column * 4 + 3];
      }
    }
    return result;
  }

  function crearMatrizProyeccion(aspectRatio) {
    const fieldOfView = 42 * Math.PI / 180;
    const near = 0.1;
    const far = 20;
    const scale = 1 / Math.tan(fieldOfView / 2);
    return new Float32Array([
      scale / aspectRatio, 0, 0, 0,
      0, scale, 0, 0,
      0, 0, (far + near) / (near - far), -1,
      0, 0, 2 * far * near / (near - far), 0
    ]);
  }

  function crearMatrizVista(progress) {
    const latitude = firstStoryLatitude;
    const longitude = firstStoryLongitude + progress * Math.PI;
    const cosLatitude = Math.cos(latitude);
    const sinLatitude = Math.sin(latitude);
    const cosLongitude = Math.cos(longitude);
    const sinLongitude = Math.sin(longitude);
    const east = [-sinLongitude, 0, cosLongitude];
    const north = [-sinLatitude * cosLongitude, cosLatitude, -sinLatitude * sinLongitude];
    const center = [cosLatitude * cosLongitude, sinLatitude, cosLatitude * sinLongitude];
    const geographicView = new Float32Array([
      east[0], north[0], center[0], 0,
      east[1], north[1], center[1], 0,
      east[2], north[2], center[2], 0,
      0, 0, -3.25, 1
    ]);
    return multiplicarMatrices(geographicView, meshToGeographic);
  }

  function enlazarMalla(program, mesh) {
    const positionLocation = gl.getAttribLocation(program, "aPosition");
    const normalLocation = gl.getAttribLocation(program, "aNormal");
    const uvLocation = gl.getAttribLocation(program, "aUv");

    [
      [positionLocation, mesh.positionBuffer, 3],
      [normalLocation, mesh.normalBuffer, 3],
      [uvLocation, mesh.uvBuffer, 2]
    ].forEach(([location, buffer, components]) => {
      if (location < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, components, gl.FLOAT, false, 0, 0);
    });
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  function enlazarTextura(program, uniformName, texture, unit) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(gl.getUniformLocation(program, uniformName), unit);
  }

  let rotationProgress = 0;

  function dibujarMalla(program, mesh, projection, modelView) {
    gl.useProgram(program);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uProjection"), false, projection);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uModelView"), false, modelView);
    enlazarMalla(program, mesh);
  }

  function dibujar() {
    if (failedTexture || loadedTextures !== Object.keys(textureFiles).length) return;

    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(bounds.width * pixelRatio);
    const height = Math.round(bounds.height * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    const projection = crearMatrizProyeccion(width / height);
    const modelView = crearMatrizVista(rotationProgress);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(earthProgram);
    enlazarTextura(earthProgram, "uAlbedo", textures.albedo, 0);
    enlazarTextura(earthProgram, "uNightLights", textures.nightLights, 1);
    dibujarMalla(earthProgram, earthMesh, projection, modelView);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(cloudsProgram);
    enlazarTextura(cloudsProgram, "uClouds", textures.clouds, 2);
    dibujarMalla(cloudsProgram, cloudsMesh, projection, modelView);
    dibujarMalla(atmosphereProgram, atmosphereMesh, projection, modelView);
    gl.depthMask(true);
  }

  let scheduledFrame = false;
  function actualizarRecorrido() {
    scheduledFrame = false;
    if (menuInicio.hidden) return;

    const centers = paradas.map(parada => {
      const bounds = parada.getBoundingClientRect();
      return bounds.top + window.scrollY + bounds.height / 2;
    });
    const span = centers[centers.length - 1] - centers[0];
    const viewportCenter = window.scrollY + window.innerHeight / 2;
    const progress = span > 0
      ? Math.max(0, Math.min(1, (viewportCenter - centers[0]) / span))
      : 0;
    rotationProgress = progress;

    const activeIndex = progress < 0.5 ? 0 : 1;
    paradas.forEach((parada, index) => {
      parada.classList.toggle("activo", index === activeIndex);
      if (index === activeIndex) {
        parada.setAttribute("aria-current", "step");
      } else {
        parada.removeAttribute("aria-current");
      }
    });
    contadorPlaneta.textContent = `${String(activeIndex + 1).padStart(2, "0")} / ${String(paradas.length).padStart(2, "0")}`;
    dibujar();
  }

  function programarRecorrido() {
    if (scheduledFrame) return;
    scheduledFrame = true;
    requestAnimationFrame(actualizarRecorrido);
  }

  window.addEventListener("scroll", programarRecorrido, { passive: true });
  window.addEventListener("resize", programarRecorrido);
  new MutationObserver(programarRecorrido).observe(menuInicio, {
    attributes: true,
    attributeFilter: ["hidden"]
  });
  programarRecorrido();
})();
