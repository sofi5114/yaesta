import {Directive, ElementRef, HostListener, forwardRef, inject} from '@angular/core';
import {ControlValueAccessor, NG_VALUE_ACCESSOR} from '@angular/forms';

export const PATRON_TELEFONO = '9[0-9]{8}|44[0-9]{6}';

export function telefonoNacional(valor:string) {
  return valor.trim().replace(/^\+51\s*/, '').replace(/[ -]/g,'').replace(/^044/,'44');
}

@Directive({
  selector:'input[telefonoLocal]',
  providers:[{provide:NG_VALUE_ACCESSOR,useExisting:forwardRef(()=>TelefonoLocal),multi:true}]
})
export class TelefonoLocal implements ControlValueAccessor {
  private campo=inject(ElementRef<HTMLInputElement>).nativeElement;
  private anterior='';
  private cambiar: (valor:string)=>void=()=>{};
  private tocado: ()=>void=()=>{};

  writeValue(valor:string|null){this.anterior=telefonoNacional(valor??'');this.campo.value=this.anterior;}
  registerOnChange(fn:(valor:string)=>void){this.cambiar=fn;}
  registerOnTouched(fn:()=>void){this.tocado=fn;}
  setDisabledState(disabled:boolean){this.campo.disabled=disabled;}
  @HostListener('blur') blur(){this.tocado();}
  @HostListener('input') entrada(){
    const nuevo=telefonoNacional(this.campo.value);
    if(/^(?:|4|44[0-9]{0,6}|9[0-9]{0,8})$/.test(nuevo)){
      this.anterior=nuevo;
      this.campo.value=nuevo;
      this.cambiar(nuevo);
    } else {
      this.campo.value=this.anterior;
    }
  }
}
