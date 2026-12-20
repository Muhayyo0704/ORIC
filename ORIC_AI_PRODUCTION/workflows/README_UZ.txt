COMFYUI WORKFLOW TALABLARI
-------------------------
Rasm va video generatsiyasi ComfyUI serveri orqali ishlaydi.

1) ComfyUI'da kerakli model va workflow'ni o'rnating.
2) Workflow'ni API formatida eksport qiling (Save (API Format)).
3) image_workflow.json va video_workflow.json nomi bilan shu papkaga qo'ying.
4) Workflow JSON ichidagi prompt matnini __PROMPT__ bilan almashtiring.
5) app.py dagi comfy_generate funksiyasi workflow ichidan __PROMPT__ ni topib,
   matn bilan almashtiradi va /prompt endpointiga yuboradi.

Muhim: video workflow ishlashi uchun video model/node'lari ComfyUI serverida
o'rnatilgan bo'lishi kerak. Render oddiy web-serveri GPU inference'ni o'zi bajarmaydi.
