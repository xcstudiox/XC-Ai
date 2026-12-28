// npm install --prefix release/vision-deps --ignore-scripts @mediapipe/tasks-vision@0.10.21 tesseract.js@6.0.1 @zxing/library@0.21.3 @tesseract.js-data/eng@1.0.0
const fs=require("node:fs"),root="release/vision-deps/node_modules/",out="www/vendor/vision/";
fs.mkdirSync(out,{recursive:true});
function copy(path,name=path.split('/').pop()){fs.copyFileSync(root+path,out+name);}
copy('@mediapipe/tasks-vision/vision_bundle.cjs','vision.js');
for(const file of fs.readdirSync(root+'@mediapipe/tasks-vision/wasm'))copy('@mediapipe/tasks-vision/wasm/'+file);
for(const n of ['tesseract.min.js','worker.min.js']){
  copy('tesseract.js/dist/'+n);copy('tesseract.js/dist/'+n+'.LICENSE.txt');
}
copy('tesseract.js-core/tesseract-core-lstm.wasm.js');
// AAPT expands .gz assets and strips that suffix. Use the same bytes and path everywhere.
fs.writeFileSync(out+'eng.traineddata',require('node:zlib').gunzipSync(
  fs.readFileSync(root+'@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')));
copy('@zxing/library/umd/index.min.js','zxing.js');
for(const name of ['@zxing/library','tesseract.js','tesseract.js-core']){
  const file=fs.readdirSync(root+name).find(n=>/^LICENSE/.test(n));
  if(file)copy(name+'/'+file,name.split('/').pop()+'-LICENSE.txt');
}
