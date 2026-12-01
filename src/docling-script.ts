/** Runs offline in a configured local Python environment; stdout is a bounded data protocol. */
export const DOCLING_SCRIPT=String.raw`
import sys,json,importlib.metadata,contextlib
from docling.document_converter import DocumentConverter,PdfFormatOption
from docling.datamodel.base_models import InputFormat,ConversionStatus
from docling.datamodel.pipeline_options import PdfPipelineOptions,AcceleratorOptions,AcceleratorDevice
with contextlib.redirect_stdout(sys.stderr):
    opts=PdfPipelineOptions(do_ocr=False,do_table_structure=False,enable_remote_services=False)
    opts.accelerator_options=AcceleratorOptions(num_threads=4,device=AcceleratorDevice.CPU)
    opts.heading_hierarchy_options.enabled=True
    result=DocumentConverter(format_options={InputFormat.PDF:PdfFormatOption(pipeline_options=opts)}).convert(sys.argv[1])
    if result.status!=ConversionStatus.SUCCESS:
        raise RuntimeError('incomplete conversion')
    doc=result.document.export_to_dict()
items=[]
def resolve(ref):
    a,b=ref['$ref'].strip('#/').split('/')
    return doc[a][int(b)]
def walk(node):
    if node.get('text','').strip():
        prov=[]
        for p in node.get('prov',[]):
            box=p['bbox'];size=doc['pages'][str(p['page_no'])]['size'];h=size['height']
            top=h-box['t'] if box['coord_origin']=='BOTTOMLEFT' else box['t']
            bottom=h-box['b'] if box['coord_origin']=='BOTTOMLEFT' else box['b']
            prov.append(dict(page=p['page_no'],charspan=p['charspan'],bbox=dict(l=box['l'],r=box['r'],t=top,b=bottom,width=size['width'],height=h)))
        items.append(dict(id=node['self_ref'],text=node['text'],label=node['label'],level=node.get('level'),prov=prov))
    for child in node.get('children',[]):
        walk(resolve(child))
walk(doc['body'])
print(json.dumps(dict(schemaVersion=1,version=importlib.metadata.version('docling'),pageCount=len(doc['pages']),elements=items),ensure_ascii=False))
`;
