const fs = require("node:fs");
const target = "www/vendor/";
fs.mkdirSync(target,{recursive:true});
for (const src of ["build/three.module.js","build/three.core.js","examples/jsm/loaders/GLTFLoader.js","examples/jsm/loaders/HDRLoader.js",
  "examples/jsm/utils/BufferGeometryUtils.js","examples/jsm/utils/SkeletonUtils.js","LICENSE"]) {
  const file = src.split("/").pop();
  const body = fs.readFileSync("node_modules/three/"+src, "utf8")
    .replaceAll("from 'three'","from './three.module.js'").replaceAll("from '../utils/","from './");
  fs.writeFileSync(target+file,body);
}
